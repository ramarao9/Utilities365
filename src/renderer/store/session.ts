import { create } from 'zustand'
import type { AccessToken, ConnectionSummary, SignInResult, SignedInUser } from '@shared/ipc'

interface SessionState {
  connection: ConnectionSummary | null
  user: SignedInUser | null
  token: AccessToken | null
  setSession(result: SignInResult): void
  setToken(token: AccessToken): void
  clear(): void
}

export const useSession = create<SessionState>()((set) => ({
  connection: null,
  user: null,
  token: null,
  setSession: ({ connection, user, token }) => set({ connection, user, token }),
  setToken: (token) => set({ token }),
  clear: () => set({ connection: null, user: null, token: null })
}))

export const isSignedIn = (): boolean => useSession.getState().connection !== null

let inflight: Promise<string> | null = null

/**
 * Returns a valid access token for the current connection, asking the main
 * process for a fresh one (silently) when it is about to expire.
 */
export async function getAccessToken(): Promise<string> {
  const { connection, token, setToken } = useSession.getState()
  if (!connection) throw new Error('Not signed in.')
  if (token && token.expiresOn > Date.now()) return token.accessToken

  inflight ??= window.u365.auth
    .getToken(connection.id)
    .then((fresh) => {
      setToken(fresh)
      return fresh.accessToken
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}
