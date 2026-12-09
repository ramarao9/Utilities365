import { describe, expect, it } from 'vitest'
import { parseAuthorityFromHeader } from './authority'

describe('parseAuthorityFromHeader', () => {
  it('extracts the tenant authority from a Dataverse WWW-Authenticate header', () => {
    const header =
      'Bearer authorization_uri=https://login.microsoftonline.com/72f988bf-86f1-41af-91ab-2d7cd011db47/oauth2/authorize, resource_id=https://contoso.crm.dynamics.com/'
    expect(parseAuthorityFromHeader(header)).toBe('https://login.microsoftonline.com/72f988bf-86f1-41af-91ab-2d7cd011db47')
  })

  it('supports quoted values and sovereign clouds', () => {
    expect(parseAuthorityFromHeader('Bearer authorization_uri="https://login.microsoftonline.us/abc/oauth2/authorize"')).toBe(
      'https://login.microsoftonline.us/abc'
    )
  })

  it('ignores authorities on unknown hosts', () => {
    expect(parseAuthorityFromHeader('Bearer authorization_uri=https://login.evil.example/abc/oauth2/authorize')).toBeUndefined()
    expect(parseAuthorityFromHeader('Bearer realm=""')).toBeUndefined()
  })
})
