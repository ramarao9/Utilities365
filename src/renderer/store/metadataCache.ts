import { create } from 'zustand'

/**
 * Per-connection cache of Dataverse metadata used by the CLI and IntelliSense.
 * Cleared on sign-out or when switching connections.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- Dataverse metadata payloads are untyped JSON. */
export interface MetadataCacheState {
  entities: any[]
  entitiesAttributeCollection: any[]
  entitiesViewData: any[]
  apps: any[]
  systemForms: any[]
  crmUsers: any[]
  clear(): void
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const empty = {
  entities: [],
  entitiesAttributeCollection: [],
  entitiesViewData: [],
  apps: [],
  systemForms: [],
  crmUsers: []
}

export const useMetadataCache = create<MetadataCacheState>()((set) => ({
  ...empty,
  clear: () => set(empty)
}))

/** Imperative helpers for non-React domain services. */
export const metadataCache = {
  get: useMetadataCache.getState,
  set: (partial: Partial<Omit<MetadataCacheState, 'clear'>>) => useMetadataCache.setState(partial)
}
