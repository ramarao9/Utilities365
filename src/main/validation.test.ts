import { describe, expect, it } from 'vitest'
import { normalizeOrgUrl, parseAiChatRequest, parseAiSettingsInput, parseExternalUrl, parseSignInRequest } from './validation'

const appId = '11111111-2222-3333-4444-555555555555'

describe('normalizeOrgUrl', () => {
  it('accepts Dataverse hosts across clouds and strips paths', () => {
    expect(normalizeOrgUrl('https://contoso.crm.dynamics.com/main.aspx')).toBe('https://contoso.crm.dynamics.com')
    expect(normalizeOrgUrl(' https://contoso.crm4.dynamics.com ')).toBe('https://contoso.crm4.dynamics.com')
    expect(normalizeOrgUrl('https://contoso.crm.microsoftdynamics.us')).toBe('https://contoso.crm.microsoftdynamics.us')
  })

  it('rejects http, non-Dataverse hosts and look-alikes', () => {
    expect(() => normalizeOrgUrl('http://contoso.crm.dynamics.com')).toThrow(/https/)
    expect(() => normalizeOrgUrl('https://evil.example.com')).toThrow()
    expect(() => normalizeOrgUrl('https://dynamics.com.evil.example')).toThrow()
    expect(() => normalizeOrgUrl('not a url')).toThrow()
  })
})

describe('parseSignInRequest', () => {
  const base = { name: 'Dev', orgUrl: 'https://contoso.crm.dynamics.com', authType: 'interactive', appId, remember: true }

  it('accepts a saved connection id or a new connection', () => {
    const id = crypto.randomUUID()
    expect(parseSignInRequest({ connectionId: id })).toEqual({ connectionId: id })
    expect(parseSignInRequest({ connection: base })).toMatchObject({ connection: { name: 'Dev' } })
  })

  it('rejects unknown fields, bad GUIDs and bad auth types', () => {
    expect(() => parseSignInRequest({ connection: { ...base, extra: 1 } })).toThrow()
    expect(() => parseSignInRequest({ connection: { ...base, appId: 'nope' } })).toThrow(/appId/)
    expect(() => parseSignInRequest({ connection: { ...base, authType: 'password' } })).toThrow()
    expect(() => parseSignInRequest({ connectionId: '../../etc' })).toThrow()
  })

  it('treats an empty tenant as not provided', () => {
    const r = parseSignInRequest({ connection: { ...base, tenant: '' } }) as { connection: { tenant?: string } }
    expect(r.connection.tenant).toBeUndefined()
  })
})

describe('parseExternalUrl', () => {
  it('allows https links to Dataverse, Microsoft and GitHub', () => {
    expect(parseExternalUrl('https://contoso.crm.dynamics.com/main.aspx?id=1')).toContain('contoso')
    expect(parseExternalUrl('https://learn.microsoft.com/')).toBe('https://learn.microsoft.com/')
    expect(parseExternalUrl('https://github.com/ramarao9/Utilities365')).toContain('github.com')
  })

  it('blocks other schemes and hosts', () => {
    for (const url of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'http://contoso.crm.dynamics.com',
      'https://evil.example.com',
      'smb://x/y'
    ]) {
      expect(() => parseExternalUrl(url)).toThrow()
    }
  })
})

describe('Local AI input parsers', () => {
  const settings = { enabled: true, baseUrl: 'http://127.0.0.1:5273/v1', model: 'phi', requestTimeoutSec: 120 }

  it('accepts settings and rejects unknown fields or silly timeouts', () => {
    expect(parseAiSettingsInput(settings)).toMatchObject(settings)
    expect(() => parseAiSettingsInput({ ...settings, extra: 1 })).toThrow()
    expect(() => parseAiSettingsInput({ ...settings, requestTimeoutSec: 1 })).toThrow(/requestTimeoutSec/)
  })

  it('bounds chat requests', () => {
    const requestId = crypto.randomUUID()
    expect(parseAiChatRequest({ requestId, messages: [{ role: 'user', content: 'hi' }] })).toMatchObject({ requestId })
    expect(() => parseAiChatRequest({ requestId: 'x', messages: [{ role: 'user', content: 'hi' }] })).toThrow()
    expect(() => parseAiChatRequest({ requestId, messages: [{ role: 'tool', content: 'hi' }] })).toThrow()
    expect(() => parseAiChatRequest({ requestId, messages: [] })).toThrow()
    const big = 'x'.repeat(150_000)
    expect(() =>
      parseAiChatRequest({
        requestId,
        messages: [
          { role: 'system', content: big },
          { role: 'user', content: big }
        ]
      })
    ).toThrow(/too long/)
  })
})
