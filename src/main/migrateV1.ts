import { randomUUID } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import Store from 'electron-store'
import { canEncrypt, encrypt } from './secrets'
import { listConnections, upsertConnection, type ConnectionRecord } from './connections'
import { isDataverseHost } from './validation'

/** Shape of a connection saved by Utilities365 v1 (electron-store "config.json"). */
interface V1Connection {
  name?: string
  orgUrl?: string
  authType?: string
  appId?: string
  clientSecret?: string
  authority?: string
  isMSFTApp?: boolean
  accountId?: string
  account?: { username?: string }
}

const V1_MSFT_SAMPLE_APP_ID = '51f81489-12ee-4a9e-aaae-a2591f45987d'

/**
 * One-time migration from v1:
 *  - imports saved connections (except ones that relied on Microsoft's sample app,
 *    which can't be used with system-browser sign-in),
 *  - moves client secrets into OS-encrypted storage,
 *  - deletes the v1 plaintext token cache and plaintext secrets.
 * Users sign in once more after upgrading.
 */
export function migrateFromV1(): void {
  const userData = app.getPath('userData')
  const legacyConfig = join(userData, 'config.json')

  if (existsSync(legacyConfig)) {
    const legacy = new Store<{ Connections?: V1Connection[] }>({ name: 'config' })
    const v1 = legacy.get('Connections') ?? []
    const existing = new Set(listConnections().map((c) => `${c.orgUrl}|${c.appId}`))

    for (const c of v1) {
      const record = toRecord(c)
      if (!record || existing.has(`${record.orgUrl}|${record.appId}`)) continue
      upsertConnection(record)
    }

    // Remove the plaintext secrets and tokens v1 left behind.
    legacy.delete('Connections')
    if (legacy.size === 0) rmSync(legacyConfig, { force: true })
  }

  rmSync(join(userData, 'cache.json'), { force: true })
}

function toRecord(c: V1Connection): ConnectionRecord | undefined {
  if (!c.orgUrl || !c.appId || c.isMSFTApp || c.appId === V1_MSFT_SAMPLE_APP_ID) return undefined

  let orgUrl: string
  try {
    const url = new URL(c.orgUrl)
    if (url.protocol !== 'https:' || !isDataverseHost(url.hostname)) return undefined
    orgUrl = url.origin
  } catch {
    return undefined
  }

  const authType = c.authType === 'Client Credentials' ? 'clientCredentials' : 'interactive'
  const secret = authType === 'clientCredentials' && c.clientSecret && canEncrypt() ? encrypt(c.clientSecret) : undefined

  return {
    id: randomUUID(),
    name: c.name?.trim() || new URL(orgUrl).hostname,
    orgUrl,
    authType,
    appId: c.appId,
    authority: c.authority?.replace(/\/+$/, '') || 'https://login.microsoftonline.com/organizations',
    remember: true,
    encryptedSecret: secret,
    username: c.account?.username
  }
}
