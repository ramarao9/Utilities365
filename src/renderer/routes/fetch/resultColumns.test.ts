// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { idOnlyColumns, resultColumns } from './resultColumns'

const xml = `<fetch><entity name="account">
  <attribute name="name"/><attribute name="primarycontactid"/><attribute name="address1_city"/>
  <link-entity name="contact" alias="pc" from="contactid" to="primarycontactid" link-type="outer">
    <attribute name="birthdate"/><attribute name="lastname"/><attribute name="emailaddress1" alias="email"/>
  </link-entity>
</entity></fetch>`
const id = '6fe30699-2662-f111-a826-7ced8d22015c'

describe('result columns', () => {
  it('lists every queried column in XML order even when no row has a value', () => {
    const rows = [
      { accountid: id, name: 'Dunder Mifflin', _primarycontactid_value: id, 'pc.lastname': 'Turner' },
      { accountid: id, name: 'Test Company 1', address1_city: 'New York' }
    ]
    expect(resultColumns(xml, rows)).toEqual([
      'name',
      '_primarycontactid_value',
      'address1_city',
      'pc.birthdate',
      'pc.lastname',
      'email',
      'accountid'
    ])
  })

  it('falls back to row keys for unreadable XML', () => {
    expect(resultColumns('<fetch', [{ a: 1 }])).toEqual(['a'])
  })

  it('finds columns that hold only IDs, ignoring empty ones', () => {
    const rows = [
      { accountid: id, name: 'A', _primarycontactid_value: id },
      { accountid: id, name: id, _primarycontactid_value: null }
    ]
    expect([...idOnlyColumns(['accountid', 'name', '_primarycontactid_value', 'pc.birthdate'], rows)]).toEqual([
      'accountid',
      '_primarycontactid_value'
    ])
  })
})
