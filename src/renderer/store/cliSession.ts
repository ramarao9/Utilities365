import { create } from 'zustand'
import type { CliResponse } from '@/domain/interfaces/CliResponse'

/** CLI output, history and variables. Kept across tab switches; cleared on sign-out. */
interface CliSessionState {
  outputs: CliResponse[]
  history: string[]
  /** Results of previous commands, by `$name=` output variable (or `result`). */
  variables: Record<string, unknown>
  append(...outputs: CliResponse[]): void
  pushHistory(command: string): void
  setVariable(name: string, value: unknown): void
  clear(): void
  /** Clears everything including history (sign-out). */
  reset(): void
}

export const useCliSession = create<CliSessionState>()((set) => ({
  outputs: [],
  history: [],
  variables: {},
  append: (...outputs) => set((s) => ({ outputs: [...s.outputs, ...outputs] })),
  pushHistory: (command) => set((s) => (s.history.at(-1) === command ? s : { history: [...s.history, command] })),
  setVariable: (name, value) => set((s) => ({ variables: { ...s.variables, [name]: value } })),
  clear: () => set({ outputs: [], variables: {} }),
  reset: () => set({ outputs: [], variables: {}, history: [] })
}))
