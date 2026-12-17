import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchTableViews } from './views'

const mocks = vi.hoisted(() => ({ retrieveMultiple: vi.fn() }))
vi.mock('@/lib/dataverse', () => ({ retrieveMultiple: mocks.retrieveMultiple }))

beforeEach(() => {
  mocks.retrieveMultiple.mockReset()
})

describe('fetchTableViews', () => {
  it('lists active system views (default first) and personal views, keeping same-named ones', async () => {
    mocks.retrieveMultiple.mockImplementation(async ({ collection }: { collection: string }) =>
      collection === 'savedqueries'
        ? {
            value: [
              { savedqueryid: 's2', name: 'Inactive Accounts', fetchxml: '<fetch/>' },
              { savedqueryid: 's1', name: 'My Active Accounts', fetchxml: '<fetch/>', isdefault: true },
              { savedqueryid: 's3', name: 'Active Accounts', fetchxml: '<fetch/>' },
              { savedqueryid: 's4', name: 'No XML', fetchxml: null }
            ]
          }
        : { value: [{ userqueryid: 'u1', name: 'Active Accounts', fetchxml: '<fetch/>' }] }
    )
    const result = await fetchTableViews('account')
    expect(result.warning).toBe('')
    expect(result.views.map((view) => [view.kind, view.id])).toEqual([
      ['system', 's1'],
      ['system', 's3'],
      ['system', 's2'],
      ['personal', 'u1']
    ])
    expect(mocks.retrieveMultiple).toHaveBeenCalledWith({
      collection: 'savedqueries',
      select: ['savedqueryid', 'name', 'fetchxml', 'isdefault'],
      filter: "returnedtypecode eq 'account' and querytype eq 0 and statecode eq 0 and fetchxml ne null"
    })
    expect(mocks.retrieveMultiple).toHaveBeenCalledWith(expect.objectContaining({ collection: 'userqueries' }))
  })

  it('still returns system views when personal views fail, and fails when both do', async () => {
    mocks.retrieveMultiple.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'userqueries') throw new Error('No privilege')
      return { value: [{ savedqueryid: 's1', name: 'Active', fetchxml: '<fetch/>' }] }
    })
    const result = await fetchTableViews('account')
    expect(result.views).toHaveLength(1)
    expect(result.warning).toBe('Personal views could not be loaded.')
    mocks.retrieveMultiple.mockRejectedValue(new Error('Offline'))
    await expect(fetchTableViews('account')).rejects.toThrow('Offline')
    await expect(fetchTableViews("x' or 1 eq 1")).rejects.toThrow('Invalid table')
  })
})
