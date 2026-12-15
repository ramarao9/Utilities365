// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { hasBaseIdProjection } from './selection'

describe('base ID projection', () => {
  it('accepts explicit base primary IDs or all base attributes', () => {
    expect(hasBaseIdProjection('<fetch><entity name="account"><attribute name="accountid"/></entity></fetch>', 'accountid')).toBe(
      true
    )
    expect(hasBaseIdProjection('<fetch><entity name="account"><all-attributes/></entity></fetch>', 'accountid')).toBe(true)
    expect(hasBaseIdProjection('<fetch><entity name="account"/></fetch>', 'accountid')).toBe(true)
  })

  it('rejects aliases, linked IDs, missing IDs and distinct results', () => {
    expect(
      hasBaseIdProjection(
        '<fetch><entity name="account"><attribute name="accountid" alias="other"/></entity></fetch>',
        'accountid'
      )
    ).toBe(false)
    expect(
      hasBaseIdProjection(
        '<fetch><entity name="account"><attribute name="name"/><link-entity name="contact"><attribute name="accountid"/></link-entity></entity></fetch>',
        'accountid'
      )
    ).toBe(false)
    expect(
      hasBaseIdProjection(
        '<fetch distinct="true"><entity name="account"><attribute name="accountid"/></entity></fetch>',
        'accountid'
      )
    ).toBe(false)
    expect(
      hasBaseIdProjection(
        '<fetch><entity name="account"><attribute name="accountid"/><link-entity name="contact" alias="c"><attribute name="fullname" alias="accountid"/></link-entity></entity></fetch>',
        'accountid'
      )
    ).toBe(false)
  })
})
