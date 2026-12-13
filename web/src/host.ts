import type { SignInResult } from '@shared/ipc'
import { isDataverseHost } from './hosts'

export interface HostContext {
  getClientUrl(): string
  userSettings: { userName: string }
}

export function hostSession(context: HostContext | undefined, origin: string): SignInResult {
  if (!context) throw new Error('Open this resource in an authenticated model-driven app.')
  const url = new URL(context.getClientUrl())
  if (url.protocol !== 'https:' || !isDataverseHost(url.hostname) || url.username || url.password || url.port ||
      url.pathname !== '/' || url.search || url.hash || url.origin !== origin) {
    throw new Error('The web resource and Dataverse environment must share the same HTTPS origin.')
  }
  return {
    connection: {
      id: 'host', name: url.hostname, orgUrl: url.origin, authType: 'interactive', appId: '',
      authority: '', remember: false, hasSecret: false
    },
    user: { username: context.userSettings.userName },
    token: { accessToken: '', expiresOn: 0 }
  }
}
