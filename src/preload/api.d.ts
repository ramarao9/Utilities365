import type { U365Api } from '@shared/ipc'

declare global {
  interface Window {
    u365: U365Api
  }
}

export {}
