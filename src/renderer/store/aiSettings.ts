import { create } from 'zustand'
import type { AiSettings, AiSettingsInput } from '@shared/ipc'
import { isDesktop } from '@/lib/platform'

interface AiSettingsState {
  settings: AiSettings | null
  loading: boolean
  error: string
  load(): Promise<void>
  save(input: AiSettingsInput): Promise<AiSettings>
  /** Applies a change reported by the main process (e.g. Foundry Local moved to a new port). */
  patch(changes: Partial<AiSettings>): void
}

export const useAiSettings = create<AiSettingsState>()((set, get) => ({
  settings: null,
  loading: false,
  error: '',
  load: async () => {
    if (!isDesktop || get().loading) return
    set({ loading: true, error: '' })
    try {
      set({ settings: await window.u365.ai.getSettings() })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Local AI settings could not be loaded.' })
    } finally {
      set({ loading: false })
    }
  },
  save: async (input) => {
    const settings = await window.u365.ai.saveSettings(input)
    set({ settings, error: '' })
    return settings
  },
  patch: (changes) => {
    const current = get().settings
    if (current) set({ settings: { ...current, ...changes } })
  }
}))

/** Local AI is usable: desktop app, enabled, and a model is chosen. */
export const aiReady = (settings: AiSettings | null): settings is AiSettings =>
  isDesktop && !!settings?.enabled && !!settings.model
