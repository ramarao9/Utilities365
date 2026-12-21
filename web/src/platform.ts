import type { AccessToken, U365Api } from '@shared/ipc'
import { isDataverseHost } from './hosts'

let tokenProvider: (() => Promise<AccessToken>) | undefined
let signOutHandler: (() => Promise<void>) | undefined

export function setBrowserAuth(provider: () => Promise<AccessToken>, signOut: () => Promise<void>): void {
  tokenProvider = provider
  signOutHandler = signOut
}

function unsupported(): never {
  throw new Error('This operation is not available in the browser.')
}

export function installBrowserPlatform(): void {
  const api: U365Api = {
    app: { info: async () => ({ version: '2', platform: 'browser' }) },
    connections: { list: async () => unsupported(), remove: async () => unsupported() },
    auth: {
      signIn: async () => unsupported(),
      getToken: async () => {
        if (!tokenProvider) throw new Error('Sign in again to continue.')
        return tokenProvider()
      },
      signOut: async () => {
        if (!signOutHandler) throw new Error('No browser session is active.')
        await signOutHandler()
        tokenProvider = undefined
        signOutHandler = undefined
      },
      cancel: async () => unsupported()
    },
    clipboard: {
      writeText: async (text) => {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this context.')
        await navigator.clipboard.writeText(text)
      }
    },
    shell: {
      openExternal: async (raw) => {
        const url = new URL(raw)
        const host = url.hostname.toLowerCase()
        const trusted = host === 'github.com' || host.endsWith('.microsoft.com') || isDataverseHost(host)
        if (url.protocol !== 'https:' || !trusted || url.username || url.password || url.port) {
          throw new Error('This external URL is not allowed.')
        }
        window.open(url.href, '_blank', 'noopener,noreferrer')
      }
    },
    // Local AI runs through the desktop app's main process only.
    ai: {
      getSettings: async () => unsupported(),
      saveSettings: async () => unsupported(),
      test: async () => unsupported(),
      detectFoundry: async () => unsupported(),
      startFoundry: async () => unsupported(),
      loadModel: async () => unsupported(),
      chat: async () => unsupported(),
      cancel: async () => unsupported()
    }
  }
  Object.defineProperty(window, 'u365', { value: api, configurable: false, writable: false })
}
