// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { parseQuerySpec, type QuerySpec } from './querySpec'
import type { TableSchema } from './schemaContext'
import { specToFetchXml } from './specToFetchXml'

const account: TableSchema = {
  table: 'account',
  label: 'Account',
  primaryId: 'accountid',
  primaryName: 'name',
  columns: [
    { name: 'accountid', type: 'Uniqueidentifier' },
    { name: 'name', label: 'Account Name', type: 'String' },
    { name: 'address1_city', label: 'City', type: 'String' },
    { name: 'revenue', label: 'Annual Revenue', type: 'Money' },
    { name: 'createdon', label: 'Created On', type: 'DateTime' },
    { name: 'donotemail', label: 'Do not allow Emails', type: 'Boolean' },
    { name: 'primarycontactid', label: 'Primary Contact', type: 'Lookup' },
    {
      name: 'industrycode',
      label: 'Industry',
      type: 'Picklist',
      options: [
        { value: 1, label: 'Accounting' },
        { value: 2, label: 'Agriculture and Non-petrol Natural Resource Extraction' }
      ]
    },
    {
      name: 'statecode',
      label: 'Status',
      type: 'State',
      options: [
        { value: 0, label: 'Active' },
        { value: 1, label: 'Inactive' }
      ]
    }
  ],
  lookups: [
    {
      attribute: 'primarycontactid',
      table: 'contact',
      label: 'Primary Contact',
      relationship: {
        SchemaName: 'account_primary_contact',
        ReferencedEntity: 'contact',
        ReferencedAttribute: 'contactid',
        ReferencingEntity: 'account',
        ReferencingAttribute: 'primarycontactid'
      }
    }
  ]
}

const contact: TableSchema = {
  table: 'contact',
  primaryId: 'contactid',
  primaryName: 'fullname',
  columns: [
    { name: 'contactid', type: 'Uniqueidentifier' },
    { name: 'fullname', type: 'String' },
    { name: 'emailaddress1', type: 'String' }
  ],
  lookups: []
}

function spec(input: unknown): QuerySpec {
  const parsed = parseQuerySpec(input)
  if ('error' in parsed) throw new Error(parsed.error)
  return parsed.spec
}

const build = (input: unknown) => specToFetchXml(spec(input), account, { primarycontactid: contact })
const doc = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml')

describe('specToFetchXml', () => {
  it('builds columns, filters, orders and top', () => {
    const { xml, errors } = build({
      columns: ['name', 'address1_city'],
      filter: {
        type: 'and',
        conditions: [
          { attribute: 'statecode', operator: 'eq', value: 0 },
          { attribute: 'address1_city', operator: 'equals', value: 'Seattle' },
          { attribute: 'createdon', operator: 'this-year' }
        ]
      },
      orders: [{ attribute: 'createdon', descending: true }],
      top: 50
    })
    expect(errors).toEqual([])
    const root = doc(xml).documentElement
    expect(root.getAttribute('top')).toBe('50')
    const names = Array.from(root.querySelectorAll('entity > attribute')).map((item) => item.getAttribute('name'))
    expect(names).toEqual(expect.arrayContaining(['accountid', 'name', 'address1_city']))
    const conditions = Array.from(root.querySelectorAll('condition')).map((item) => [
      item.getAttribute('attribute'),
      item.getAttribute('operator'),
      item.getAttribute('value')
    ])
    expect(conditions).toEqual([
      ['statecode', 'eq', '0'],
      ['address1_city', 'eq', 'Seattle'],
      ['createdon', 'this-year', null]
    ])
    expect(root.querySelector('order')?.getAttribute('descending')).toBe('true')
  })

  it('maps choice labels to values and wraps contains in wildcards', () => {
    const { xml, errors } = build({
      columns: ['name'],
      filter: {
        conditions: [
          { attribute: 'industrycode', operator: 'eq', value: 'accounting' },
          { attribute: 'name', operator: 'contains', value: 'contoso' },
          { attribute: 'donotemail', operator: 'eq', value: true }
        ]
      }
    })
    expect(errors).toEqual([])
    const values = Array.from(doc(xml).querySelectorAll('condition')).map((item) => item.getAttribute('value'))
    expect(values).toEqual(['1', '%contoso%', '1'])
  })

  it('supports OR groups, nested groups and list operators', () => {
    const { xml, errors } = build({
      filter: {
        type: 'or',
        conditions: [{ attribute: 'address1_city', operator: 'in', value: ['Seattle', 'Redmond'] }],
        filters: [{ type: 'and', conditions: [{ attribute: 'revenue', operator: '>', value: '$1,000,000' }] }]
      }
    })
    expect(errors).toEqual([])
    const outer = doc(xml).querySelector('entity > filter')!
    expect(outer.getAttribute('type')).toBe('or')
    expect(Array.from(outer.querySelectorAll('value')).map((item) => item.textContent)).toEqual(['Seattle', 'Redmond'])
    expect(outer.querySelector(':scope > filter > condition')?.getAttribute('value')).toBe('1000000')
  })

  it('joins through a lookup with related columns and an inner filter', () => {
    const { xml, errors } = build({
      columns: ['name'],
      links: [
        {
          lookup: 'primarycontactid',
          columns: ['emailaddress1'],
          filter: { conditions: [{ attribute: 'emailaddress1', operator: 'not-null' }] }
        }
      ]
    })
    expect(errors).toEqual([])
    const link = doc(xml).querySelector('link-entity')!
    expect(link.getAttribute('name')).toBe('contact')
    expect(link.getAttribute('from')).toBe('contactid')
    expect(link.getAttribute('to')).toBe('primarycontactid')
    expect(link.getAttribute('link-type')).toBe('inner')
    expect(link.querySelector('attribute')?.getAttribute('name')).toBe('emailaddress1')
  })

  it('leaves out and reports invented columns, bad values and lookups matched by name', () => {
    const { xml, errors } = build({
      columns: ['name', 'favouritecolour'],
      filter: {
        conditions: [
          { attribute: 'industrycode', operator: 'eq', value: 'Rocket science' },
          { attribute: 'primarycontactid', operator: 'eq', value: 'Jane Doe' },
          { attribute: 'createdon', operator: 'gt', value: 'last tuesday' },
          { attribute: 'name', operator: 'sounds-like', value: 'x' },
          { attribute: 'name', operator: 'eq' }
        ]
      },
      links: [{ lookup: 'parentaccountid', columns: ['name'] }],
      orders: [{ attribute: 'nope' }],
      top: 99999
    })
    expect(errors).toHaveLength(9)
    expect(errors.join('\n')).toMatch(/favouritecolour/)
    expect(errors.join('\n')).toMatch(/1=Accounting/)
    expect(errors.join('\n')).toMatch(/add a link on lookup primarycontactid/)
    expect(errors.join('\n')).toMatch(/YYYY-MM-DD/)
    expect(errors.join('\n')).toMatch(/sounds-like/)
    expect(errors.join('\n')).toMatch(/parentaccountid/)
    // What's left is still a valid query.
    expect(doc(xml).querySelectorAll('condition')).toHaveLength(0)
    expect(doc(xml).documentElement.hasAttribute('top')).toBe(false)
  })

  it('falls back to the primary name when no valid columns are given', () => {
    const { xml } = build({})
    const names = Array.from(doc(xml).querySelectorAll('attribute')).map((item) => item.getAttribute('name'))
    expect(names.sort()).toEqual(['accountid', 'name'])
  })
})

describe('parseQuerySpec', () => {
  it('accepts common variations from small models', () => {
    const parsed = spec({
      columns: [{ name: 'name' }],
      conditions: [{ attribute: 'statecode', operator: 'eq', value: 0 }],
      order: { column: 'createdon', direction: 'desc' }
    })
    expect(parsed.columns).toEqual(['name'])
    expect(parsed.filter?.conditions).toHaveLength(1)
    expect(parsed.orders).toEqual([expect.objectContaining({ attribute: 'createdon', descending: true })])
  })

  it('moves keys a model nested inside filter back to the top level', () => {
    // Real reply shape from qwen2.5-3b.
    const parsed = spec({
      columns: ['name'],
      filter: {
        type: 'and',
        conditions: [{ attribute: 'statecode', operator: 'eq', value: 0 }],
        filters: [],
        links: [],
        orders: [{ attribute: 'createdon', descending: true }],
        top: 50
      }
    })
    expect(parsed.top).toBe(50)
    expect(parsed.orders).toEqual([expect.objectContaining({ attribute: 'createdon', descending: true })])
    expect(parsed.filter?.conditions).toHaveLength(1)
  })

  it('explains shape problems', () => {
    expect(parseQuerySpec({ columns: 'name' })).toMatchObject({ error: expect.stringContaining('columns') })
  })
})

describe('specToFetchXml cleanup', () => {
  it('drops filter groups that end up empty', () => {
    const parsed = parseQuerySpec({
      filter: { type: 'or', conditions: [{ attribute: 'bogus', operator: 'eq', value: 1 }], filters: [{ conditions: [] }] }
    })
    if ('error' in parsed) throw new Error(parsed.error)
    const { xml, errors } = specToFetchXml(parsed.spec, account, {})
    expect(errors).toHaveLength(1)
    expect(xml).not.toContain('<filter')
  })
})
