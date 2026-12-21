import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ retrieveAttributes: vi.fn(), retrieveEntity: vi.fn() }))
vi.mock('@/lib/dataverse', () => ({ retrieveAttributes: mocks.retrieveAttributes, retrieveEntity: mocks.retrieveEntity }))

import { buildPromptContext, clearSchemaCache, loadTableSchema, rankColumns, tokenize, type TableSchema } from './schemaContext'

afterEach(() => {
  vi.resetAllMocks()
  clearSchemaCache()
})

const label = (text: string) => ({ UserLocalizedLabel: { Label: text } })

const schema: TableSchema = {
  table: 'account',
  primaryId: 'accountid',
  primaryName: 'name',
  columns: [
    { name: 'accountid', type: 'Uniqueidentifier' },
    { name: 'name', label: 'Account Name', type: 'String' },
    { name: 'address1_city', label: 'Address 1: City', type: 'String' },
    { name: 'telephone1', label: 'Main Phone', type: 'String' },
    { name: 'industrycode', label: 'Industry', type: 'Picklist', options: [{ value: 1, label: 'Accounting' }] },
    { name: 'statecode', label: 'Status', type: 'State' },
    { name: 'createdon', label: 'Created On', type: 'DateTime' }
  ],
  lookups: []
}

describe('tokenize', () => {
  it('drops stop words and stems plurals', () => {
    expect(tokenize('Show me the accounts in Seattle with phones')).toEqual(['account', 'seattle', 'phone'])
  })
})

describe('rankColumns', () => {
  it('keeps key columns and matches by name, label and choice label', () => {
    const names = rankColumns(schema, 'accounting firms by city').map((column) => column.name)
    expect(names.slice(0, 2).sort()).toEqual(['accountid', 'name'])
    expect(names).toEqual(expect.arrayContaining(['address1_city', 'industrycode', 'statecode', 'createdon']))
    expect(names).not.toContain('telephone1')
  })
})

describe('loadTableSchema', () => {
  it('reads columns, choices and lookups, skipping virtual columns, and caches', async () => {
    mocks.retrieveAttributes.mockImplementation((_key: string, cast?: string) =>
      Promise.resolve(
        cast === 'Microsoft.Dynamics.CRM.PicklistAttributeMetadata'
          ? { value: [{ LogicalName: 'industrycode', OptionSet: { Options: [{ Value: 1, Label: label('Accounting') }] } }] }
          : cast
            ? { value: [] }
            : {
                value: [
                  { LogicalName: 'name', DisplayName: label('Account Name'), AttributeType: 'String' },
                  { LogicalName: 'industrycode', DisplayName: label('Industry'), AttributeType: 'Picklist' },
                  { LogicalName: 'primarycontactid', DisplayName: label('Primary Contact'), AttributeType: 'Lookup' },
                  { LogicalName: 'primarycontactidname', AttributeType: 'String', AttributeOf: 'primarycontactid' },
                  { LogicalName: 'secret', AttributeType: 'String', IsValidForRead: false },
                  { LogicalName: 'entityimage', AttributeType: 'Virtual' }
                ]
              }
      )
    )
    mocks.retrieveEntity.mockResolvedValue({
      DisplayName: label('Account'),
      PrimaryIdAttribute: 'accountid',
      PrimaryNameAttribute: 'name',
      ManyToOneRelationships: [
        {
          SchemaName: 'account_primary_contact',
          ReferencedEntity: 'contact',
          ReferencedAttribute: 'contactid',
          ReferencingEntity: 'account',
          ReferencingAttribute: 'primarycontactid'
        }
      ]
    })
    const loaded = await loadTableSchema('account')
    expect(loaded.columns.map((column) => column.name)).toEqual(['industrycode', 'name', 'primarycontactid'])
    expect(loaded.columns[0].options).toEqual([{ value: 1, label: 'Accounting' }])
    expect(loaded.lookups).toEqual([
      expect.objectContaining({ attribute: 'primarycontactid', table: 'contact', label: 'Primary Contact' })
    ])
    await loadTableSchema('account')
    expect(mocks.retrieveEntity).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid table names without calling Dataverse', async () => {
    await expect(loadTableSchema("account') or 1 eq 1")).rejects.toThrow()
    expect(mocks.retrieveAttributes).not.toHaveBeenCalled()
  })
})

describe('buildPromptContext', () => {
  it('lists columns with choices and includes columns of a mentioned related table', async () => {
    const withLookup: TableSchema = {
      ...schema,
      lookups: [
        {
          attribute: 'primarycontactid',
          table: 'contact',
          label: 'Primary Contact',
          relationship: {
            SchemaName: 'x',
            ReferencedEntity: 'contact',
            ReferencedAttribute: 'contactid',
            ReferencingEntity: 'account',
            ReferencingAttribute: 'primarycontactid'
          }
        }
      ]
    }
    mocks.retrieveAttributes.mockImplementation((_key: string, cast?: string) =>
      Promise.resolve(
        cast ? { value: [] } : { value: [{ LogicalName: 'emailaddress1', DisplayName: label('Email'), AttributeType: 'String' }] }
      )
    )
    mocks.retrieveEntity.mockResolvedValue({
      PrimaryIdAttribute: 'contactid',
      PrimaryNameAttribute: 'fullname',
      ManyToOneRelationships: []
    })
    const context = await buildPromptContext(withLookup, 'accounting accounts with their primary contact email')
    expect(context.text).toContain('industrycode | Industry | Picklist | choices: 1=Accounting')
    expect(context.text).toContain('primarycontactid -> contact (Primary Contact)')
    expect(context.text).toContain('Columns of contact (join with lookup primarycontactid)')
    expect(context.text).toContain('emailaddress1 | Email | String')
    expect(Object.keys(context.related)).toEqual(['primarycontactid'])
    // Columns that didn't rank are still named so the model can map e.g. a city to address1_city.
    expect(context.text).toContain(
      'Other columns (logical name (label)):\naddress1_city (Address 1: City), telephone1 (Main Phone)'
    )
  })

  it('leaves bookkeeping columns out of the other-columns list', async () => {
    const context = await buildPromptContext(
      {
        ...schema,
        columns: [
          ...schema.columns,
          { name: 'versionnumber', type: 'BigInt' },
          { name: 'revenue_base', type: 'Money' },
          { name: 'websiteurl', label: 'Website', type: 'String' }
        ]
      },
      'x'
    )
    expect(context.text).toContain('websiteurl (Website)')
    expect(context.text).not.toContain('versionnumber')
    expect(context.text).not.toContain('revenue_base')
  })
})
