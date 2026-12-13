import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  configure: vi.fn(),
  initialize: vi.fn(),
  login: vi.fn(),
  silent: vi.fn(),
  logout: vi.fn(),
  setAccount: vi.fn(),
  setBrowserAuth: vi.fn()
}))

vi.mock('@azure/msal-browser', () => ({
  PublicClientApplication: class {
    constructor(config: unknown) { mocks.configure(config) }
    initialize = mocks.initialize
    loginPopup = mocks.login
    acquireTokenSilent = mocks.silent
    logoutPopup = mocks.logout
    setActiveAccount = mocks.setAccount
  },
  InteractionRequiredAuthError: class extends Error {}
}))
vi.mock('./platform', () => ({ setBrowserAuth: mocks.setBrowserAuth }))

import { prepareSignIn } from './auth'

describe('delegated browser authentication', () => {
  const account = { username: 'user@example.com', name: 'Example User' }
  const expiry = new Date('2030-01-01T00:00:00Z')
  const appId = '12345678-1234-1234-1234-123456789abc'
  const tenant = '87654321-4321-4321-4321-cba987654321'
  const org = 'https://contoso.crm.dynamics.com'

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('document', { baseURI: 'https://app.example/index.html' })
    vi.stubGlobal('window', { location: { href: 'https://app.example/index.html#/home' } })
    mocks.login.mockResolvedValue({ account, accessToken: 'delegated-token', expiresOn: expiry })
    mocks.silent.mockResolvedValue({ accessToken: 'renewed-token', expiresOn: expiry })
    mocks.initialize.mockResolvedValue(undefined)
    mocks.logout.mockResolvedValue(undefined)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('constructs only a public-client configuration and requests delegated access', async () => {
    const signIn = await prepareSignIn(org, appId, tenant)
    expect(mocks.login).not.toHaveBeenCalled()
    const result = await signIn()
    expect(mocks.configure).toHaveBeenCalledWith({
      auth: {
        clientId: appId,
        authority: `https://login.microsoftonline.com/${tenant}`,
        redirectUri: 'https://app.example/redirect.html'
      },
      cache: { cacheLocation: 'sessionStorage' }
    })
    expect(mocks.login).toHaveBeenCalledWith({ scopes: [`${org}/user_impersonation`] })
    expect(result.connection.authType).toBe('interactive')
    expect(result.user?.username).toBe(account.username)
    const [refresh, logout] = mocks.setBrowserAuth.mock.calls[0]
    await expect(refresh()).resolves.toEqual({ accessToken: 'renewed-token', expiresOn: expiry.getTime() })
    expect(mocks.silent).toHaveBeenCalledWith({ account, scopes: [`${org}/user_impersonation`] })
    await logout()
    expect(mocks.logout).toHaveBeenCalledWith({ account, mainWindowRedirectUri: window.location.href })
  })
})
