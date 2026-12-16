// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { addColumn, addCondition, addRelationship, fetchTargets, starterFetch } from './guidedFetch'

const source =
  '<fetch><entity name="account"><attribute name="name"/><filter type="or"><condition attribute="name" operator="eq" value="x"/></filter><link-entity name="contact" alias="c"><attribute name="fullname"/></link-entity></entity></fetch>'

describe('guided FetchXML additions', () => {
  it('preserves existing clauses while adding linked columns and conditions', () => {
    const updated = addCondition(addColumn(source, 'c', 'emailaddress1'), '', 'name', 'eq', 'A & "B"')
    const doc = new DOMParser().parseFromString(updated, 'application/xml')
    expect(doc.querySelector('filter[type="or"] condition')?.getAttribute('value')).toBe('x')
    expect(doc.querySelector('link-entity attribute[name="emailaddress1"]')).not.toBeNull()
    expect(doc.querySelector('filter[type="and"] condition')?.getAttribute('value')).toBe('A & "B"')
    expect(fetchTargets(updated)).toEqual([
      { key: '', name: 'account' },
      { key: 'c', name: 'contact' }
    ])
  })

  it('adds a relationship using Dataverse metadata and a unique alias', () => {
    const updated = addRelationship(source, {
      SchemaName: 'account_primary_contact',
      ReferencingEntity: 'account',
      ReferencingAttribute: 'primarycontactid',
      ReferencedEntity: 'contact',
      ReferencedAttribute: 'contactid'
    })
    const link = new DOMParser().parseFromString(updated, 'application/xml').querySelector('link-entity[alias="related1"]')
    expect(link?.getAttribute('from')).toBe('contactid')
    expect(link?.getAttribute('to')).toBe('primarycontactid')
  })

  it('refuses ambiguous or unsupported edits', () => {
    expect(() => addColumn(source, '', 'name')).toThrow('already selected')
    expect(() => fetchTargets('<fetch><entity name="account"><link-entity name="contact"/></entity></fetch>')).toThrow(
      'unique alias'
    )
    expect(() => addCondition('<fetch distinct="true"><entity name="account"/></fetch>', '', 'name', 'eq', 'x')).toThrow(
      'distinct'
    )
  })

  it('preserves declarations and refuses narrowing an implicit all-column base projection', () => {
    const xml = `<?xml version="1.0"?><!--kept--><fetch><entity name="account"><attribute name="name"/></entity></fetch>`
    const updated = addColumn(xml, '', 'accountnumber')
    expect(updated).toMatch(/^<\?xml version="1.0"\?>/)
    expect(updated).toContain('<!--kept-->')
    expect(() => addColumn('<fetch><entity name="account"/></fetch>', '', 'name')).toThrow('already selects all columns')
  })
  it('builds a starter query with primary columns and rejects invalid names', () => {
    expect(starterFetch('contact', 'contactid', 'fullname')).toBe(
      '<fetch>\n  <entity name="contact">\n    <attribute name="contactid" />\n    <attribute name="fullname" />\n  </entity>\n</fetch>'
    )
    expect(starterFetch('activitypointer', 'activityid', null)).toContain('<attribute name="activityid" />\n  </entity>')
    expect(fetchTargets(starterFetch('contact', 'contactid'))).toEqual([{ key: '', name: 'contact' }])
    expect(() => starterFetch('bad"name', 'id')).toThrow()
    expect(() => starterFetch('contact', 'x" /><all-attributes')).toThrow()
  })
})
