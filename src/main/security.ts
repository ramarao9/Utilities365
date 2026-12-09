import { join, normalize, relative, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, protocol, session, shell, type WebContents } from 'electron'
import { isDataverseHost } from './validation'

const devServerUrl = process.env['ELECTRON_RENDERER_URL']
export const isDev = Boolean(devServerUrl) && process.env['NODE_ENV'] !== 'production'

/**
 * In production the renderer is served from app://u365/ instead of file://, so
 * it has a real, unique origin (needed for CORS and a tight CSP) and cannot
 * read arbitrary files from disk.
 */
const APP_SCHEME = 'app'
const APP_HOST = 'u365'
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`
const rendererRoot = join(import.meta.dirname, '../renderer')

export const rendererOrigin = isDev && devServerUrl ? new URL(devServerUrl).origin : APP_ORIGIN
export const rendererUrl = isDev && devServerUrl ? devServerUrl : `${APP_ORIGIN}/index.html`

/** Must run before the app's `ready` event. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ])
}

/** Serves files from the packaged renderer folder only. */
export function serveAppScheme(): void {
  protocol.handle(APP_SCHEME, (request) => {
    const url = new URL(request.url)
    if (url.host !== APP_HOST) return new Response('Not found', { status: 404 })

    const filePath = normalize(join(rendererRoot, decodeURIComponent(url.pathname)))
    const rel = relative(rendererRoot, filePath)
    if (rel.startsWith('..') || isAbsolute(rel)) return new Response('Forbidden', { status: 403 })

    return net.fetch(pathToFileURL(filePath).href)
  })
}

/** True only for our own renderer page. */
export function isTrustedRendererUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).origin === rendererOrigin
  } catch {
    return false
  }
}

// CSP host wildcards match subdomains at any depth (e.g. org.crm4.dynamics.com).
const dataverseConnectSrc = [
  'https://*.dynamics.com',
  'https://*.dynamics.cn',
  'https://*.microsoftdynamics.us',
  'https://*.microsoftdynamics.de',
  'https://*.appsplatform.us'
]

function contentSecurityPolicy(): string {
  const devSources = isDev && devServerUrl ? ` ${rendererOrigin} ws://${new URL(devServerUrl).host}` : ''
  return [
    "default-src 'self'",
    // Vite's dev server injects an inline React Refresh preamble.
    `script-src 'self'${isDev ? " 'unsafe-inline'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self' ${dataverseConnectSrc.join(' ')}${devSources}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'"
  ].join('; ')
}

function setHeader(headers: Record<string, string[]>, name: string, value: string): void {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) delete headers[key]
  }
  headers[name] = [value]
}

/** Session-wide hardening. Call once after `ready`, before creating windows. */
export function hardenSession(): void {
  const ses = session.defaultSession
  const csp = contentSecurityPolicy()

  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) }
    let host = ''
    try {
      host = new URL(details.url).hostname
    } catch {
      /* ignore */
    }

    if (details.resourceType === 'mainFrame' && isTrustedRendererUrl(details.url)) {
      setHeader(headers, 'Content-Security-Policy', csp)
    } else if (isDataverseHost(host)) {
      // Dataverse's CORS behaviour for non-web origins varies; allow exactly our origin.
      setHeader(headers, 'Access-Control-Allow-Origin', rendererOrigin)
      setHeader(
        headers,
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Accept, Prefer, OData-MaxVersion, OData-Version, If-Match, If-None-Match, MSCRM.SuppressDuplicateDetection, MSCRMCallerID, CallerObjectId, MSCRM.BypassCustomPluginExecution'
      )
      setHeader(headers, 'Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS')
      setHeader(headers, 'Access-Control-Expose-Headers', 'OData-EntityId, OData-Version, Preference-Applied, Location, ETag')
      if (details.method === 'OPTIONS') {
        return callback({ responseHeaders: headers, statusLine: 'HTTP/1.1 204 No Content' })
      }
    }
    callback({ responseHeaders: headers })
  })

  // The app needs no camera, mic, notifications, geolocation, etc.
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
}

/** Per-window hardening: no navigation away from the app, no new windows. */
export function hardenWebContents(contents: WebContents): void {
  contents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url)) event.preventDefault()
  })
  contents.on('will-redirect', (event, url) => {
    if (!isTrustedRendererUrl(url)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())

  contents.setWindowOpenHandler(({ url }) => {
    // Links to Dataverse/Microsoft open in the user's browser; everything else is dropped.
    try {
      const { protocol: scheme, hostname } = new URL(url)
      if (scheme === 'https:' && (isDataverseHost(hostname) || hostname.endsWith('.microsoft.com'))) {
        void shell.openExternal(url)
      }
    } catch {
      /* ignore malformed */
    }
    return { action: 'deny' }
  })
}
