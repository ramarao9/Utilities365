import { PublicClientApplication, InteractionRequiredAuthError, type AccountInfo } from '@azure/msal-browser'
import type { AccessToken, SignInResult } from '@shared/ipc'
import { setBrowserAuth } from './platform'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function validateConfig(orgInput: string, appId: string, tenant: string): string {
  const url = new URL(orgInput.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/' ||
      url.search || url.hash || !url.hostname.toLowerCase().endsWith('.dynamics.com')) {
    throw new Error('Enter the HTTPS origin of a public-cloud Dataverse environment.')
  }
  if (!GUID.test(appId) || !GUID.test(tenant)) throw new Error('Enter valid application and tenant ID GUIDs.')
  return url.origin
}

export async function prepareSignIn(orgInput: string, appId: string, tenant: string): Promise<() => Promise<SignInResult>> {
  const orgUrl = validateConfig(orgInput, appId, tenant)
  const redirectUri = new URL('redirect.html', document.baseURI).href
  const msal = new PublicClientApplication({
    auth: { clientId: appId, authority: `https://login.microsoftonline.com/${tenant}`, redirectUri },
    cache: { cacheLocation: 'sessionStorage' }
  })
  await msal.initialize()
  const scopes = [`${orgUrl}/user_impersonation`]
  return async () => {
    const result = await msal.loginPopup({ scopes })
    const account: AccountInfo | null = result.account
    if (!account || !result.accessToken || !result.expiresOn) throw new Error('Sign-in did not return a usable token.')
    msal.setActiveAccount(account)

    const token: AccessToken = { accessToken: result.accessToken, expiresOn: result.expiresOn.getTime() }
    setBrowserAuth(async () => {
      try {
        const fresh = await msal.acquireTokenSilent({ account, scopes })
        if (!fresh.expiresOn) throw new Error('The token expiry was not supplied.')
        return { accessToken: fresh.accessToken, expiresOn: fresh.expiresOn.getTime() }
      } catch (error) {
        if (error instanceof InteractionRequiredAuthError) {
          throw new Error('Your sign-in needs attention. Sign out and sign in again.', { cause: error })
        }
        throw error
      }
    }, async () => { await msal.logoutPopup({ account, mainWindowRedirectUri: window.location.href }) })

    return {
      connection: {
        id: crypto.randomUUID(), name: new URL(orgUrl).hostname, orgUrl, authType: 'interactive',
        appId, tenant, authority: `https://login.microsoftonline.com/${tenant}`, remember: false, hasSecret: false
      },
      user: { username: account.username, name: account.name },
      token
    }
  }
}
