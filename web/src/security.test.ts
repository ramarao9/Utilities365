import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateConfig } from './auth'
import { hostSession } from './host'
import { installBrowserPlatform } from './platform'

const appId = '12345678-1234-1234-1234-123456789abc'
const tenant = '87654321-4321-4321-4321-cba987654321'
const org = 'https://contoso.crm.dynamics.com'

describe('standalone configuration', () => {
  it('accepts a public cloud origin and IDs', () => {
    expect(validateConfig(`${org}/`, appId, tenant)).toBe(org)
  })

  it.each([
    'http://contoso.crm.dynamics.com',
    'https://contoso.crm.dynamics.com.evil.example',
    'https://user@contoso.crm.dynamics.com',
    'https://contoso.crm.dynamics.com:444',
    `${org}/path`,
    `${org}/?x=1`,
    'https://contoso.crm.microsoftdynamics.us'
  ])('rejects unsupported origin %s', (url) => {
    expect(() => validateConfig(url, appId, tenant)).toThrow()
  })

  it('rejects invalid tenant or application IDs', () => {
    expect(() => validateConfig(org, 'bad', tenant)).toThrow()
    expect(() => validateConfig(org, appId, 'bad')).toThrow()
  })
})

describe('model-driven host session', () => {
  const context = { getClientUrl: () => org, userSettings: { userName: 'User' } }
  it('uses the host user and same-origin environment', () => {
    const result = hostSession(context, org)
    expect(result.connection.orgUrl).toBe(org)
    expect(result.user?.username).toBe('User')
  })

  describe('browser platform', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('uses the browser clipboard only when requested and propagates denials', async () => {
      const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'))
      vi.stubGlobal('window', {})
      vi.stubGlobal('navigator', { clipboard: { writeText } })
      installBrowserPlatform()
      expect(writeText).not.toHaveBeenCalled()
      await expect(window.u365.clipboard.writeText('value')).rejects.toThrow('Permission denied')
      expect(writeText).toHaveBeenCalledWith('value')
    })

    it('rejects external links outside the allowed HTTPS hosts', async () => {
      const open = vi.fn()
      vi.stubGlobal('window', { open })
      installBrowserPlatform()
      await expect(window.u365.shell.openExternal('https://github.com.evil.example/')).rejects.toThrow()
      await expect(window.u365.shell.openExternal('javascript:alert(1)')).rejects.toThrow()
      await window.u365.shell.openExternal('https://github.com/ramarao9/Utilities365')
      expect(open).toHaveBeenCalledOnce()
    })
  })
  it('rejects a missing context and cross-origin hosts', () => {
    expect(() => hostSession(undefined, org)).toThrow()
    expect(() => hostSession(context, 'https://other.crm.dynamics.com')).toThrow()
  })
  it('rejects untrusted or path-based host URLs', () => {
    expect(() => hostSession({ ...context, getClientUrl: () => 'https://evil.example' }, 'https://evil.example')).toThrow()
    expect(() => hostSession({ ...context, getClientUrl: () => `${org}/org` }, org)).toThrow()
  })
})
