import Store from 'electron-store'
import type { AuthType, ConnectionSummary } from '@shared/ipc'

/** A connection as persisted on disk. Secrets are only ever stored encrypted. */
export interface ConnectionRecord {
  id: string
  name: string
  orgUrl: string
  authType: AuthType
  appId: string
  tenant?: string
  authority: string
  remember: boolean
  /** safeStorage-encrypted client secret (base64). */
  encryptedSecret?: string
  homeAccountId?: string
  username?: string
  lastUsedAt?: string
}

interface SettingsSchema {
  schemaVersion: number
  connections: ConnectionRecord[]
}

let store: Store<SettingsSchema> | undefined

function getStore(): Store<SettingsSchema> {
  store ??= new Store<SettingsSchema>({
    name: 'settings',
    defaults: { schemaVersion: 2, connections: [] }
  })
  return store
}

export function listConnections(): ConnectionRecord[] {
  return getStore().get('connections')
}

export function getConnection(id: string): ConnectionRecord | undefined {
  return listConnections().find((c) => c.id === id)
}

export function upsertConnection(record: ConnectionRecord): void {
  const connections = listConnections().filter((c) => c.id !== record.id)
  connections.push(record)
  getStore().set('connections', connections)
}

export function removeConnection(id: string): ConnectionRecord | undefined {
  const all = listConnections()
  const existing = all.find((c) => c.id === id)
  getStore().set(
    'connections',
    all.filter((c) => c.id !== id)
  )
  return existing
}

export function toSummary(record: ConnectionRecord): ConnectionSummary {
  return {
    id: record.id,
    name: record.name,
    orgUrl: record.orgUrl,
    authType: record.authType,
    appId: record.appId,
    tenant: record.tenant,
    authority: record.authority,
    remember: record.remember,
    hasSecret: Boolean(record.encryptedSecret),
    username: record.username,
    lastUsedAt: record.lastUsedAt
  }
}
