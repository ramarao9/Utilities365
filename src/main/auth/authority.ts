import { AppError } from '../errors'
import { AUTHORITY_HOSTS } from '../validation'

/**
 * Works out the Entra ID authority for a Dataverse org.
 *
 * If the user supplied a tenant we use it. Otherwise we ask the org: an
 * unauthenticated call to /api/data returns 401 with
 *   WWW-Authenticate: Bearer authorization_uri=https://login.microsoftonline.com/<tenant>/oauth2/authorize, ...
 */
export async function resolveAuthority(orgUrl: string, tenant?: string): Promise<string> {
  if (tenant) return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}`

  let header: string | null
  try {
    const res = await fetch(`${orgUrl}/api/data`, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000)
    })
    header = res.headers.get('www-authenticate')
  } catch (err) {
    throw new AppError(
      'org_unreachable',
      `Could not reach ${orgUrl}. Check the Org URL and your network connection. (${(err as Error).message})`
    )
  }

  const authority = header ? parseAuthorityFromHeader(header) : undefined
  if (!authority) {
    throw new AppError(
      'authority_not_found',
      'Could not discover the Entra ID tenant for this org. Enter the tenant id or domain manually.'
    )
  }
  return authority
}

export function parseAuthorityFromHeader(header: string): string | undefined {
  const match = /authorization_uri="?([^",\s]+)"?/i.exec(header)
  if (!match?.[1]) return undefined
  try {
    const url = new URL(match[1])
    const tenant = url.pathname.split('/').filter(Boolean)[0]
    if (url.protocol !== 'https:' || !AUTHORITY_HOSTS.includes(url.hostname.toLowerCase()) || !tenant) {
      return undefined
    }
    return `${url.origin}/${tenant}`
  } catch {
    return undefined
  }
}
