// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  addColumn,
  addColumns,
  addCondition,
  addFilterGroup,
  addRelationship,
  aliasProblem,
  fetchTargets,
  listFilterGroups,
  prepareViewFetch,
  selectedColumns,
  starterFetch,
  uniqueAlias
} from './guidedFetch'

const source =
  '<fetch><entity name="account"><attribute name="name"/><filter type="or"><condition attribute="name" operator="eq" value="x"/></filter><link-entity name="contact" alias="c"><attribute name="fullname"/></link-entity></entity></fetch>'

describe('guided FetchXML additions', () => {
  it('preserves existing clauses while adding linked columns and conditions', () => {
    const updated = addCondition(addColumn(source, 'c', 'emailaddress1'), '', 'name', 'eq', 'A & "B"')
    const doc = new DOMParser().parseFromString(updated, 'application/xml')
    expect(doc.querySelector('filter[type="or"] condition')?.getAttribute('value')).toBe('x')
    expect(doc.querySelector('link-entity attribute[name="emailaddress1"]')).not.toBeNull()
    // Joins the existing top-level group instead of piling up one-condition filters.
    expect(doc.querySelectorAll('entity > filter')).toHaveLength(1)
    expect(doc.querySelector('filter[type="or"] condition:last-child')?.getAttribute('value')).toBe('A & "B"')
    expect(fetchTargets(updated)).toEqual([
      { key: '', name: 'account', parentKey: null, depth: 0 },
      { key: 'c', name: 'contact', parentKey: '', depth: 1, linkType: undefined }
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

  it('adds several columns in order and reports the current selection', () => {
    const xml = '<fetch><entity name="account"><attribute name="name"/><link-entity name="contact" alias="c"/></entity></fetch>'
    const updated = addColumns(xml, '', ['accountnumber', 'telephone1'])
    const doc = new DOMParser().parseFromString(updated, 'application/xml')
    expect(Array.from(doc.querySelectorAll('entity > attribute')).map((a) => a.getAttribute('name'))).toEqual([
      'accountnumber',
      'telephone1',
      'name'
    ])
    expect([...selectedColumns(updated, '').names]).toEqual(['accountnumber', 'telephone1', 'name'])
    expect(selectedColumns(updated, 'c')).toEqual({ all: false, names: new Set() })
    expect(selectedColumns('<fetch><entity name="account"/></fetch>', '').all).toBe(true)
    expect(() => addColumns(updated, '', ['emailaddress1', 'name'])).toThrow('already selected')
    expect(() => addColumns(updated, '', [])).toThrow('Select one or more')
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
    expect(fetchTargets(starterFetch('contact', 'contactid'))).toEqual([{ key: '', name: 'contact', parentKey: null, depth: 0 }])
    expect(() => starterFetch('bad"name', 'id')).toThrow()
    expect(() => starterFetch('contact', 'x" /><all-attributes')).toThrow()
  })

  it('adds conditions to a chosen group and nests AND/OR groups', () => {
    const xml = '<fetch><entity name="account"><attribute name="name"/></entity></fetch>'
    const withCondition = addCondition(xml, '', 'statecode', 'eq', '0')
    expect(listFilterGroups(withCondition, '')).toEqual([{ path: [0, 1], key: '0.1', type: 'and', depth: 0, conditions: 1 }])
    const nested = addFilterGroup(withCondition, '', 'or', [0, 1])
    expect(nested.path).toEqual([0, 1, 1])
    let updated = addCondition(nested.xml, '', 'name', 'begins-with', 'A', nested.path)
    updated = addCondition(updated, '', 'name', 'in', 'B, C ,', nested.path)
    const doc = new DOMParser().parseFromString(updated, 'application/xml')
    const or = doc.querySelector('filter[type="and"] > filter[type="or"]')!
    expect(or.children).toHaveLength(2)
    expect(or.children[0].getAttribute('operator')).toBe('begins-with')
    expect(Array.from(or.querySelectorAll('condition[operator="in"] value')).map((value) => value.textContent)).toEqual([
      'B',
      'C'
    ])
    expect(listFilterGroups(updated, '').map((group) => [group.type, group.depth, group.conditions])).toEqual([
      ['and', 0, 1],
      ['or', 1, 2]
    ])
  })

  it('validates condition values by operator and rejects foreign groups', () => {
    const xml =
      '<fetch><entity name="account"><filter><condition attribute="name" operator="eq" value="x"/></filter><link-entity name="contact" alias="c"><filter type="or"/></link-entity></entity></fetch>'
    expect(() => addCondition(xml, '', 'name', 'in', ' , ')).toThrow('one or more values')
    expect(() => addCondition(xml, '', 'createdon', 'last-x-days', 'abc')).toThrow('whole number')
    expect(addCondition(xml, '', 'createdon', 'today', 'ignored')).toContain(
      '<condition attribute="createdon" operator="today"/>'
    )
    expect(() => addCondition(xml, '', 'name', 'eq', 'y', [0, 1, 0])).toThrow('no longer available')
    expect(addCondition(xml, 'c', 'fullname', 'not-null', '', [0, 1, 0])).toContain(
      '<filter type="or"><condition attribute="fullname" operator="not-null"/></filter>'
    )
    expect(() => addCondition(xml, '', 'name', 'bogus', '')).toThrow('supported filter operator')
  })

  it('joins with a chosen alias, join type and parent table', () => {
    const xml =
      '<fetch><entity name="account"><attribute name="name"/><link-entity name="contact" alias="pc" from="contactid" to="primarycontactid"/></entity></fetch>'
    const relationship = {
      SchemaName: 'contact_owning_user',
      ReferencingEntity: 'contact',
      ReferencingAttribute: 'owninguser',
      ReferencedEntity: 'systemuser',
      ReferencedAttribute: 'systemuserid'
    }
    const updated = addRelationship(xml, relationship, {
      parentKey: 'pc',
      direction: 'many-to-one',
      alias: 'owner',
      linkType: 'outer'
    })
    const link = new DOMParser()
      .parseFromString(updated, 'application/xml')
      .querySelector('link-entity[alias="pc"] > link-entity')
    expect(link?.getAttribute('name')).toBe('systemuser')
    expect(link?.getAttribute('alias')).toBe('owner')
    expect(link?.getAttribute('link-type')).toBe('outer')
    expect(link?.getAttribute('from')).toBe('systemuserid')
    expect(link?.getAttribute('to')).toBe('owninguser')
    expect(() => addRelationship(xml, relationship, { parentKey: 'pc', alias: 'PC' })).toThrow('already uses this alias')
    expect(() => addRelationship(xml, relationship, { parentKey: '', alias: 'x' })).toThrow('does not belong')
  })

  it('reports join depth and parents, and stops joining two levels deep', () => {
    const xml =
      '<fetch><entity name="account"><link-entity name="contact" alias="pc" link-type="outer"><filter><condition attribute="x" operator="null"/></filter><link-entity name="systemuser" alias="owner"/></link-entity><link-entity name="team" alias="t"/></entity></fetch>'
    expect(fetchTargets(xml).map(({ key, parentKey, depth, linkType }) => ({ key, parentKey, depth, linkType }))).toEqual([
      { key: '', parentKey: null, depth: 0, linkType: undefined },
      { key: 'pc', parentKey: '', depth: 1, linkType: 'outer' },
      { key: 'owner', parentKey: 'pc', depth: 2, linkType: undefined },
      { key: 't', parentKey: '', depth: 1, linkType: undefined }
    ])
    const relationship = {
      SchemaName: 'systemuser_businessunit',
      ReferencingEntity: 'systemuser',
      ReferencingAttribute: 'businessunitid',
      ReferencedEntity: 'businessunit',
      ReferencedAttribute: 'businessunitid'
    }
    expect(() => addRelationship(xml, relationship, { parentKey: 'owner', alias: 'bu' })).toThrow('two levels deep')
  })

  it('treats a self-referencing one-to-many relationship as child rows', () => {
    const xml = '<fetch><entity name="account"><attribute name="name"/></entity></fetch>'
    const parent = {
      SchemaName: 'account_parent_account',
      ReferencingEntity: 'account',
      ReferencingAttribute: 'parentaccountid',
      ReferencedEntity: 'account',
      ReferencedAttribute: 'accountid'
    }
    const link = (direction: 'many-to-one' | 'one-to-many') =>
      new DOMParser()
        .parseFromString(addRelationship(xml, parent, { direction, alias: 'a' }), 'application/xml')
        .querySelector('link-entity')!
    expect([link('many-to-one').getAttribute('from'), link('many-to-one').getAttribute('to')]).toEqual([
      'accountid',
      'parentaccountid'
    ])
    expect([link('one-to-many').getAttribute('from'), link('one-to-many').getAttribute('to')]).toEqual([
      'parentaccountid',
      'accountid'
    ])
  })

  it('suggests and checks aliases', () => {
    expect(uniqueAlias('contact', ['Contact', 'contact_2'])).toBe('contact_3')
    expect(uniqueAlias('new_thing', [])).toBe('new_thing')
    expect(aliasProblem('', [])).toBe('Enter an alias.')
    expect(aliasProblem('1abc', [])).toContain('letters')
    expect(aliasProblem('has space', [])).toContain('letters')
    expect(aliasProblem('ok_alias', ['other'])).toBe('')
  })

  it('gives unaliased view link-entities unique aliases and keeps the rest', () => {
    const view =
      '<fetch version="1.0" mapping="logical"><entity name="account"><attribute name="name"/><link-entity name="contact" from="contactid" to="primarycontactid" visible="false"><attribute name="fullname"/></link-entity><link-entity name="contact" alias="contact_link" from="contactid" to="createdby"/></entity></fetch>'
    const prepared = prepareViewFetch(view)
    expect(fetchTargets(prepared).map((item) => item.key)).toEqual(['', 'contact_link_2', 'contact_link'])
    expect(prepared).toContain('visible="false"')
    const ready = '<fetch><entity name="account"/></fetch>'
    expect(prepareViewFetch(ready)).toBe(ready)
    expect(() => prepareViewFetch('<savedquery/>')).toThrow('no valid FetchXML')
  })
})
