import { describe, expect, it, vi } from 'vitest'
import {
  clearAttributeLabelCache,
  columnOptionLabel,
  fetchAllTables,
  fetchAttributeLabels,
  fetchFriendlyNames,
  fetchRelatedTableNames,
  friendlyTableName,
  resultColumnLabel
} from './friendlyNames'

const mocks = vi.hoisted(() => ({ retrieveEntity: vi.fn(), retrieveEntitites: vi.fn(), retrieveAttributes: vi.fn() }))
vi.mock('@/lib/dataverse', () => mocks)

describe('friendly table names', () => {
  it('uses localized labels and falls back when metadata is missing or unavailable', async () => {
    mocks.retrieveEntity
      .mockResolvedValueOnce({ DisplayName: { UserLocalizedLabel: { Label: 'Accounts' } } })
      .mockRejectedValueOnce(new Error('Permission denied'))
    const names = await fetchFriendlyNames(['account', 'contact', 'account'])
    expect(names).toEqual({ labels: { account: 'Accounts' }, unavailable: true })
    expect(friendlyTableName('account', names.labels.account)).toBe('Accounts (account)')
    expect(friendlyTableName('account', 'Account')).toBe('Account (account)')
    expect(friendlyTableName('contact', names.labels.contact)).toBe('contact')
  })

  it('resolves related tables in batches and falls back on metadata errors', async () => {
    mocks.retrieveEntitites.mockResolvedValueOnce({
      value: [{ LogicalName: 'accountkpitem', DisplayName: { UserLocalizedLabel: { Label: 'Account KPI Item' } } }]
    })
    expect(await fetchRelatedTableNames(['accountkpitem'])).toEqual({
      labels: { accountkpitem: 'Account KPI Item' },
      unavailable: false
    })
    mocks.retrieveEntitites.mockRejectedValueOnce(new Error('403'))
    expect(await fetchRelatedTableNames(['accountkpitem'])).toEqual({ labels: {}, unavailable: true })
  })
  it('lists all Advanced Find tables sorted by friendly label', async () => {
    mocks.retrieveEntitites.mockResolvedValueOnce({
      value: [
        {
          LogicalName: 'contact',
          DisplayName: { UserLocalizedLabel: { Label: 'Contact' } },
          PrimaryIdAttribute: 'contactid',
          PrimaryNameAttribute: 'fullname'
        },
        { LogicalName: 'new_widget', PrimaryIdAttribute: 'new_widgetid', PrimaryNameAttribute: null },
        { LogicalName: 'account', DisplayName: { UserLocalizedLabel: { Label: 'Account' } }, PrimaryIdAttribute: 'accountid' },
        { LogicalName: 'bad name' }
      ]
    })
    expect(await fetchAllTables()).toEqual([
      {
        logicalName: 'account',
        displayName: 'Account',
        label: 'Account (account)',
        primaryId: 'accountid',
        primaryName: undefined
      },
      {
        logicalName: 'contact',
        displayName: 'Contact',
        label: 'Contact (contact)',
        primaryId: 'contactid',
        primaryName: 'fullname'
      },
      {
        logicalName: 'new_widget',
        displayName: undefined,
        label: 'new_widget',
        primaryId: 'new_widgetid',
        primaryName: undefined
      }
    ])
    mocks.retrieveEntitites.mockRejectedValueOnce(new Error('Forbidden'))
    await expect(fetchAllTables()).rejects.toThrow('Forbidden')
  })

  it('loads and caches column display names, reporting failed tables', async () => {
    clearAttributeLabelCache()
    mocks.retrieveAttributes.mockReset()
    mocks.retrieveAttributes
      .mockResolvedValueOnce({
        value: [
          { LogicalName: 'name', DisplayName: { UserLocalizedLabel: { Label: 'Account Name' } } },
          { LogicalName: 'unlabelled' }
        ]
      })
      .mockRejectedValueOnce(new Error('403'))
    expect(await fetchAttributeLabels(['account', 'contact'])).toEqual({
      labels: { account: { name: 'Account Name' } },
      unavailable: true
    })
    mocks.retrieveAttributes.mockResolvedValueOnce({ value: [] })
    expect(await fetchAttributeLabels(['account', 'contact'])).toEqual({
      labels: { account: { name: 'Account Name' }, contact: {} },
      unavailable: false
    })
    expect(mocks.retrieveAttributes).toHaveBeenCalledTimes(3)
    expect(columnOptionLabel('name', 'Account Name', 'friendly')).toBe('Account Name (name)')
    expect(columnOptionLabel('name', 'Account Name', 'logical')).toBe('name')
    expect(columnOptionLabel('name', undefined, 'friendly')).toBe('name')
  })

  it('maps result keys to friendly column headers', () => {
    const context = {
      base: 'account',
      aliases: { related1: 'contact' },
      columnAliases: new Set(['total']),
      labels: { account: { name: 'Account Name', primarycontactid: 'Primary Contact' }, contact: { fullname: 'Full Name' } }
    }
    expect(resultColumnLabel('name', context)).toBe('Account Name')
    expect(resultColumnLabel('_primarycontactid_value', context)).toBe('Primary Contact')
    expect(resultColumnLabel('related1.fullname', context)).toBe('Full Name (related1)')
    expect(resultColumnLabel('related1_x002e_fullname', context)).toBe('Full Name (related1)')
    expect(resultColumnLabel('_primarycontactid_value@OData.Community.Display.V1.FormattedValue', context)).toBe(
      'Primary Contact (FormattedValue)'
    )
    expect(resultColumnLabel('total', context)).toBe('total')
    expect(resultColumnLabel('unknown', context)).toBe('unknown')
    expect(resultColumnLabel('other.fullname', context)).toBe('other.fullname')
  })
})
