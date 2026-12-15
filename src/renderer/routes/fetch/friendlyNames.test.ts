import { describe, expect, it, vi } from 'vitest'
import { fetchFriendlyNames, friendlyTableName } from './friendlyNames'

const mocks = vi.hoisted(() => ({ retrieveEntity: vi.fn() }))
vi.mock('@/lib/dataverse', () => mocks)

describe('friendly table names', () => {
  it('uses localized labels and falls back when metadata is missing or unavailable', async () => {
    mocks.retrieveEntity
      .mockResolvedValueOnce({ DisplayName: { UserLocalizedLabel: { Label: 'Accounts' } } })
      .mockRejectedValueOnce(new Error('Permission denied'))
    const names = await fetchFriendlyNames(['account', 'contact', 'account'])
    expect(names).toEqual({ labels: { account: 'Accounts' }, unavailable: true })
    expect(friendlyTableName('account', names.labels.account)).toBe('Accounts (account)')
    expect(friendlyTableName('contact', names.labels.contact)).toBe('contact')
  })
})
