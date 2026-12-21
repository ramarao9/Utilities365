import { AppError } from '../errors'

/** True for hosts that always resolve to this machine. Hostnames are compared exactly, so look-alikes fail. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host === '::1') return true
  const parts = host.split('.')
  return parts.length === 4 && parts[0] === '127' && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/**
 * Validates a local AI endpoint and returns it as `<origin>/v1` (or the given path, without a trailing slash).
 * Only loopback http(s) endpoints are accepted so prompts and metadata never leave the machine.
 */
export function normalizeAiBaseUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new AppError('invalid_ai_url', 'The endpoint is not a valid URL, e.g. http://127.0.0.1:5273/v1.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError('invalid_ai_url', 'The endpoint must start with http:// or https://.')
  }
  if (url.username || url.password) {
    throw new AppError('invalid_ai_url', 'The endpoint must not contain a user name or password.')
  }
  if (url.search || url.hash) {
    throw new AppError('invalid_ai_url', 'The endpoint must not contain a query string or fragment.')
  }
  if (!isLoopbackHost(url.hostname)) {
    throw new AppError(
      'invalid_ai_url',
      'Only endpoints on this computer (localhost, 127.0.0.1 or [::1]) are allowed, so your data stays on this device.'
    )
  }
  let path = url.pathname.replace(/\/+$/, '')
  if (path.endsWith('/chat/completions')) path = path.slice(0, -'/chat/completions'.length)
  if (!path) path = '/v1'
  return `${url.origin}${path}`
}

/** `http://127.0.0.1:5273/v1` → `http://127.0.0.1:5273`. */
export function originOf(baseUrl: string): string {
  return new URL(baseUrl).origin
}
