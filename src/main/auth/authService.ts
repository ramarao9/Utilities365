import { createHash, randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { app, shell } from 'electron'
import {
  ConfidentialClientApplication,
  InteractionRequiredAuthError,
  LogLevel,
  PublicClientApplication,
  type AccountInfo,
  type AuthenticationResult,
  type Configuration
} from '@azure/msal-node'
import type { AccessToken, NewConnectionInput, SignInRequest, SignInResult } from '@shared/ipc'
import { AppError } from '../errors'
import * as store from '../connections'
import type { ConnectionRecord } from '../connections'
import { canEncrypt, decrypt, encrypt } from '../secrets'
import { normalizeOrgUrl } from '../validation'
import { resolveAuthority } from './authority'
import { createEncryptedCachePlugin } from './encryptedCachePlugin'
import { errorPage, successPage } from './templates'

interface Session {
  record: ConnectionRecord
  /** Plaintext client secret kept in memory only for unsaved connections. */
  transientSecret?: string
  account?: AccountInfo
}

/** Refresh access tokens this long before they expire. */
const EXPIRY_SKEW_MS = 5 * 60 * 1000
/** Give up on an interactive sign-in nobody completes. */
const INTERACTIVE_TIMEOUT_MS = 5 * 60 * 1000

/**
 * All Entra ID logic lives in the main process. The renderer only ever
 * receives short-lived access tokens; refresh tokens, the token cache and
 * client secrets never leave this process.
 */
export class AuthService {
  private readonly publicClients = new Map<string, PublicClientApplication>()
  private readonly confidentialClients = new Map<string, ConfidentialClientApplication>()
  private readonly sessions = new Map<string, Session>()
  private cancelPending: ((reason: AppError) => void) | undefined

  async signIn(request: SignInRequest): Promise<SignInResult> {
    const session =
      'connectionId' in request ? this.sessionFromSaved(request.connectionId) : await this.sessionFromInput(request.connection)

    const result =
      session.record.authType === 'clientCredentials'
        ? await this.acquireClientCredentials(session)
        : await this.acquireUserToken(session, { allowInteractive: true })

    session.account = result.account ?? undefined
    session.record = {
      ...session.record,
      homeAccountId: result.account?.homeAccountId ?? session.record.homeAccountId,
      username: result.account?.username ?? session.record.username,
      lastUsedAt: new Date().toISOString()
    }
    if (session.record.remember) store.upsertConnection(session.record)
    this.sessions.set(session.record.id, session)

    return {
      connection: store.toSummary(session.record),
      user: result.account ? { username: result.account.username, name: result.account.name } : null,
      token: toAccessToken(result)
    }
  }

  /** Silent token for an already signed-in connection. Never prompts. */
  async getToken(connectionId: string): Promise<AccessToken> {
    const session = this.sessions.get(connectionId)
    if (!session) throw new AppError('not_signed_in', 'This connection is not signed in.')

    const result =
      session.record.authType === 'clientCredentials'
        ? await this.acquireClientCredentials(session)
        : await this.acquireUserToken(session, { allowInteractive: false })
    return toAccessToken(result)
  }

  async signOut(connectionId: string): Promise<void> {
    const session = this.sessions.get(connectionId)
    this.sessions.delete(connectionId)
    if (!session) return

    if (session.record.authType === 'interactive') {
      const pca = this.publicClient(session.record)
      const cache = pca.getTokenCache()
      const account = session.account ?? (await this.findAccount(pca, session.record))
      if (account) await cache.removeAccount(account)
    }
  }

  /** Removes a saved connection together with its secret and token cache. */
  async forget(connectionId: string): Promise<void> {
    await this.signOut(connectionId)
    const removed = store.removeConnection(connectionId)
    if (!removed) return
    const key = clientKey(removed)
    this.publicClients.delete(`${key}|disk`)
    this.publicClients.delete(`${key}|memory`)
    this.confidentialClients.delete(key)
    const stillUsed = store.listConnections().some((c) => clientKey(c) === key)
    if (!stillUsed) await rm(cachePath(key), { force: true })
  }

  cancel(): void {
    this.cancelPending?.(new AppError('auth_cancelled', 'Sign-in was cancelled.'))
  }

  // --- sessions -------------------------------------------------------------

  private sessionFromSaved(connectionId: string): Session {
    const existing = this.sessions.get(connectionId)
    if (existing) return existing
    const record = store.getConnection(connectionId)
    if (!record) throw new AppError('not_found', 'That connection no longer exists.')
    return { record }
  }

  private async sessionFromInput(input: NewConnectionInput): Promise<Session> {
    const orgUrl = normalizeOrgUrl(input.orgUrl)
    const previous = input.id ? (store.getConnection(input.id) ?? this.sessions.get(input.id)?.record) : undefined
    const authority = await resolveAuthority(orgUrl, input.tenant)

    let encryptedSecret: string | undefined
    let transientSecret: string | undefined
    if (input.authType === 'clientCredentials') {
      const secret = input.clientSecret?.trim()
      if (secret) {
        if (input.remember) {
          if (!canEncrypt()) {
            throw new AppError(
              'encryption_unavailable',
              'Secure storage is not available on this device, so the client secret cannot be saved. Untick "Remember" to use it for this session only.'
            )
          }
          encryptedSecret = encrypt(secret)
        } else {
          transientSecret = secret
        }
      } else if (previous?.encryptedSecret && previous.appId === input.appId) {
        encryptedSecret = previous.encryptedSecret
      } else {
        throw new AppError('invalid_input', 'A client secret is required for Client Credentials.')
      }
    }

    if (input.remember && !canEncrypt()) {
      throw new AppError(
        'encryption_unavailable',
        'Secure storage (OS keychain) is not available on this device, so connections cannot be remembered.'
      )
    }

    const sameIdentity = previous && previous.orgUrl === orgUrl && previous.appId === input.appId
    const record: ConnectionRecord = {
      id: previous?.id ?? randomUUID(),
      name: input.name.trim(),
      orgUrl,
      authType: input.authType,
      appId: input.appId.toLowerCase(),
      tenant: input.tenant,
      authority,
      remember: input.remember,
      encryptedSecret,
      homeAccountId: sameIdentity ? previous.homeAccountId : undefined,
      username: sameIdentity ? previous.username : undefined
    }

    // Was remembered, now isn't: drop the saved copy.
    if (previous && !input.remember) store.removeConnection(previous.id)
    // A new or changed secret must not be shadowed by a cached client.
    if (record.authType === 'clientCredentials') this.confidentialClients.delete(clientKey(record))

    return { record, transientSecret }
  }

  // --- delegated (user) flow ----------------------------------------------

  private async acquireUserToken(
    session: Session,
    { allowInteractive }: { allowInteractive: boolean }
  ): Promise<AuthenticationResult> {
    const { record } = session
    const pca = this.publicClient(record)
    const scopes = [`${record.orgUrl}/.default`]

    const account = session.account ?? (await this.findAccount(pca, record))
    if (account) {
      try {
        const result = await pca.acquireTokenSilent({ account, scopes })
        if (result) return result
      } catch (err) {
        if (!(err instanceof InteractionRequiredAuthError)) throw err
      }
    }

    if (!allowInteractive) {
      throw new AppError('interaction_required', 'Your session has expired. Please sign in again.')
    }

    const interactive = pca.acquireTokenInteractive({
      scopes,
      loginHint: record.username,
      prompt: account ? undefined : 'select_account',
      openBrowser: async (url) => {
        await shell.openExternal(url)
      },
      successTemplate: successPage,
      errorTemplate: errorPage
    })

    return this.withCancellation(interactive)
  }

  private async findAccount(pca: PublicClientApplication, record: ConnectionRecord): Promise<AccountInfo | undefined> {
    if (!record.homeAccountId) return undefined
    const accounts = await pca.getTokenCache().getAllAccounts()
    return accounts.find((a) => a.homeAccountId === record.homeAccountId)
  }

  private withCancellation<T>(promise: Promise<T>): Promise<T> {
    this.cancel() // only one interactive sign-in at a time
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new AppError('auth_timeout', 'Sign-in timed out. Please try again.')),
        INTERACTIVE_TIMEOUT_MS
      )
      const done = () => {
        clearTimeout(timer)
        this.cancelPending = undefined
      }
      this.cancelPending = (reason) => {
        done()
        reject(reason)
      }
      promise.then(
        (value) => {
          done()
          resolve(value)
        },
        (err) => {
          done()
          reject(err)
        }
      )
    })
  }

  // --- application (client credentials) flow ------------------------------

  private async acquireClientCredentials(session: Session): Promise<AuthenticationResult> {
    const cca = this.confidentialClient(session)
    const result = await cca.acquireTokenByClientCredential({ scopes: [`${session.record.orgUrl}/.default`] })
    if (!result) throw new AppError('token_failed', 'Entra ID did not return a token.')
    return result
  }

  // --- MSAL clients -------------------------------------------------------

  private publicClient(record: ConnectionRecord): PublicClientApplication {
    const key = clientKey(record)
    const persist = record.remember && canEncrypt()
    const mapKey = `${key}|${persist ? 'disk' : 'memory'}`
    let pca = this.publicClients.get(mapKey)
    if (!pca) {
      const config: Configuration = { auth: { clientId: record.appId, authority: record.authority }, system: systemOptions }
      if (persist) config.cache = { cachePlugin: createEncryptedCachePlugin(cachePath(key)) }
      pca = new PublicClientApplication(config)
      this.publicClients.set(mapKey, pca)
    }
    return pca
  }

  private confidentialClient(session: Session): ConfidentialClientApplication {
    const { record } = session
    const key = clientKey(record)
    let cca = this.confidentialClients.get(key)
    if (!cca) {
      const clientSecret = session.transientSecret ?? (record.encryptedSecret ? decrypt(record.encryptedSecret) : undefined)
      if (!clientSecret) throw new AppError('secret_missing', 'No client secret is stored for this connection.')
      // App-only tokens are cached in memory by MSAL; nothing is written to disk.
      cca = new ConfidentialClientApplication({
        auth: { clientId: record.appId, authority: record.authority, clientSecret },
        system: systemOptions
      })
      this.confidentialClients.set(key, cca)
    }
    return cca
  }
}

const systemOptions: Configuration['system'] = {
  loggerOptions: {
    piiLoggingEnabled: false,
    logLevel: LogLevel.Warning,
    loggerCallback: (level, message) => {
      if (level <= LogLevel.Warning) console.warn(`[msal] ${message}`)
    }
  }
}

function clientKey(record: Pick<ConnectionRecord, 'authority' | 'appId'>): string {
  return createHash('sha256').update(`${record.authority.toLowerCase()}|${record.appId.toLowerCase()}`).digest('hex').slice(0, 32)
}

function cachePath(key: string): string {
  return join(app.getPath('userData'), 'token-cache', `${key}.bin`)
}

function toAccessToken(result: AuthenticationResult): AccessToken {
  return {
    accessToken: result.accessToken,
    expiresOn: (result.expiresOn?.getTime() ?? Date.now() + 30 * 60 * 1000) - EXPIRY_SKEW_MS
  }
}
