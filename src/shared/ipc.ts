/**
 * Contract between the main process, the preload bridge and the renderer.
 * Only types and constants live here so every bundle can import it safely.
 */

export const IPC = {
  appInfo: 'app:info',
  connectionsList: 'connections:list',
  connectionsRemove: 'connections:remove',
  authSignIn: 'auth:sign-in',
  authGetToken: 'auth:get-token',
  authSignOut: 'auth:sign-out',
  authCancel: 'auth:cancel',
  clipboardWrite: 'clipboard:write',
  shellOpenExternal: 'shell:open-external'
} as const

export type AuthType = 'interactive' | 'clientCredentials'

/** What the renderer sends to create (or update) a connection and sign in. */
export interface NewConnectionInput {
  /** Set when editing an existing connection. */
  id?: string
  name: string
  orgUrl: string
  authType: AuthType
  /** Entra ID application (client) id. */
  appId: string
  /** Optional Entra tenant id or domain; discovered from the org when omitted. */
  tenant?: string
  /** Client secret, only for clientCredentials. Never returned to the renderer. */
  clientSecret?: string
  /** Persist the connection (and an encrypted token cache / secret) on this device. */
  remember: boolean
}

export type SignInRequest = { connectionId: string } | { connection: NewConnectionInput }

/** A saved connection as the renderer sees it: no secrets, no tokens. */
export interface ConnectionSummary {
  id: string
  name: string
  orgUrl: string
  authType: AuthType
  appId: string
  tenant?: string
  authority: string
  remember: boolean
  hasSecret: boolean
  username?: string
  lastUsedAt?: string
}

export interface SignedInUser {
  username: string
  name?: string
}

export interface AccessToken {
  accessToken: string
  /** Epoch milliseconds. */
  expiresOn: number
}

export interface SignInResult {
  connection: ConnectionSummary
  user: SignedInUser | null
  token: AccessToken
}

export interface AppInfo {
  version: string
  platform: string
}

/** Errors crossing IPC are flattened to this shape. */
export interface IpcErrorPayload {
  code: string
  message: string
}

export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: IpcErrorPayload }

/** The API exposed on `window.u365` by the preload script. */
export interface U365Api {
  app: {
    info(): Promise<AppInfo>
  }
  connections: {
    list(): Promise<ConnectionSummary[]>
    remove(id: string): Promise<void>
  }
  auth: {
    signIn(request: SignInRequest): Promise<SignInResult>
    getToken(connectionId: string): Promise<AccessToken>
    signOut(connectionId: string): Promise<void>
    cancel(): Promise<void>
  }
  clipboard: {
    writeText(text: string): Promise<void>
  }
  shell: {
    openExternal(url: string): Promise<void>
  }
}
