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
  shellOpenExternal: 'shell:open-external',
  aiGetSettings: 'ai:get-settings',
  aiSaveSettings: 'ai:save-settings',
  aiTest: 'ai:test',
  aiDetectFoundry: 'ai:detect-foundry',
  aiStartFoundry: 'ai:start-foundry',
  aiLoadModel: 'ai:load-model',
  aiChat: 'ai:chat',
  aiCancel: 'ai:cancel'
} as const

/** Local AI (OpenAI-compatible endpoint on this machine) settings as the renderer sees them. */
export interface AiSettings {
  enabled: boolean
  /** Normalized base URL ending in /v1, e.g. http://127.0.0.1:5273/v1. Always loopback. */
  baseUrl: string
  /** Model id sent with each request; empty until the user picks one. */
  model: string
  requestTimeoutSec: number
  /** An API key is saved (encrypted). The key itself never reaches the renderer. */
  hasApiKey: boolean
  /** The endpoint was last identified as Foundry Local. */
  isFoundry: boolean
}

export interface AiSettingsInput {
  enabled: boolean
  baseUrl: string
  model: string
  requestTimeoutSec: number
  /** New API key; omitted keeps the saved one. */
  apiKey?: string
  clearApiKey?: boolean
}

export type AiProvider = 'foundry-local' | 'openai-compatible'

export interface AiModelInfo {
  id: string
  /** Foundry Local only: whether the model is loaded in memory right now. */
  loaded?: boolean
}

/** Tests an endpoint (not necessarily the saved one). */
export interface AiTestRequest {
  baseUrl: string
  /** Optional key to try; when omitted the saved key is used. */
  apiKey?: string
}

export interface AiTestResult {
  provider: AiProvider
  baseUrl: string
  models: AiModelInfo[]
  latencyMs: number
}

export interface AiDetectResult {
  /** The foundry CLI was found on this machine. */
  installed: boolean
  /** The Foundry Local service answered. */
  running: boolean
  baseUrl?: string
  message: string
}

export type AiChatRole = 'system' | 'user' | 'assistant'

export interface AiChatMessage {
  role: AiChatRole
  content: string
}

export interface AiChatRequest {
  /** Caller-generated UUID, used to cancel the request. */
  requestId: string
  messages: AiChatMessage[]
  maxTokens?: number
  temperature?: number
}

export interface AiChatResult {
  content: string
  finishReason: string
  model: string
  usage?: { promptTokens: number; completionTokens: number }
  elapsedMs: number
  /** Set when Foundry Local had moved to a new port and the saved endpoint was updated. */
  baseUrlChanged?: string
}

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
  ai: {
    getSettings(): Promise<AiSettings>
    saveSettings(input: AiSettingsInput): Promise<AiSettings>
    test(request: AiTestRequest): Promise<AiTestResult>
    detectFoundry(): Promise<AiDetectResult>
    startFoundry(): Promise<AiDetectResult>
    /** Loads a Foundry Local model into memory (no-op for other providers). */
    loadModel(model: string): Promise<void>
    chat(request: AiChatRequest): Promise<AiChatResult>
    cancel(requestId: string): Promise<void>
  }
}
