import Store from 'electron-store'
import type { AiSettings, AiSettingsInput } from '@shared/ipc'
import { AppError } from '../errors'
import { canEncrypt, decrypt, encrypt } from '../secrets'
import { normalizeAiBaseUrl } from './endpoint'

interface AiSettingsRecord {
  enabled: boolean
  baseUrl: string
  model: string
  requestTimeoutSec: number
  /** safeStorage-encrypted API key (base64). */
  encryptedApiKey?: string
  isFoundry: boolean
}

export const DEFAULT_AI_SETTINGS: AiSettingsRecord = {
  enabled: false,
  baseUrl: 'http://127.0.0.1:5273/v1',
  model: '',
  requestTimeoutSec: 180,
  isFoundry: false
}

let store: Store<{ ai: AiSettingsRecord }> | undefined

function getStore(): Store<{ ai: AiSettingsRecord }> {
  store ??= new Store<{ ai: AiSettingsRecord }>({ name: 'ai-settings', defaults: { ai: DEFAULT_AI_SETTINGS } })
  return store
}

function read(): AiSettingsRecord {
  return { ...DEFAULT_AI_SETTINGS, ...getStore().get('ai') }
}

function write(record: AiSettingsRecord): void {
  getStore().set('ai', record)
}

function toPublic(record: AiSettingsRecord): AiSettings {
  return {
    enabled: record.enabled,
    baseUrl: record.baseUrl,
    model: record.model,
    requestTimeoutSec: record.requestTimeoutSec,
    hasApiKey: Boolean(record.encryptedApiKey),
    isFoundry: record.isFoundry
  }
}

export function getAiSettings(): AiSettings {
  return toPublic(read())
}

export function saveAiSettings(input: AiSettingsInput): AiSettings {
  const current = read()
  const next: AiSettingsRecord = {
    ...current,
    enabled: input.enabled,
    baseUrl: normalizeAiBaseUrl(input.baseUrl),
    model: input.model.trim(),
    requestTimeoutSec: input.requestTimeoutSec
  }
  if (next.baseUrl !== current.baseUrl) next.isFoundry = false
  if (input.clearApiKey) next.encryptedApiKey = undefined
  if (input.apiKey) {
    if (!canEncrypt()) {
      throw new AppError('encryption_unavailable', 'Secure storage is not available, so the API key cannot be saved.')
    }
    next.encryptedApiKey = encrypt(input.apiKey)
  }
  write(next)
  return toPublic(next)
}

/** Updates what was learned about the saved endpoint (provider type, or a new Foundry Local port). */
export function updateAiEndpoint(changes: { baseUrl?: string; isFoundry?: boolean }): void {
  const current = read()
  write({
    ...current,
    ...(changes.baseUrl ? { baseUrl: normalizeAiBaseUrl(changes.baseUrl) } : {}),
    ...(changes.isFoundry !== undefined ? { isFoundry: changes.isFoundry } : {})
  })
}

/** The decrypted API key, or undefined. Main process only. */
export function getAiApiKey(): string | undefined {
  const { encryptedApiKey } = read()
  if (!encryptedApiKey) return undefined
  try {
    return decrypt(encryptedApiKey)
  } catch {
    return undefined
  }
}
