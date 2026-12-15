import { describe, expect, it, vi } from 'vitest'
import { fetchFriendlyNames, fetchRelatedTableNames, friendlyTableName } from './friendlyNames'

const mocks = vi.hoisted(() => ({ retrieveEntity: vi.fn(), retrieveEntitites: vi.fn() }))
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
})
