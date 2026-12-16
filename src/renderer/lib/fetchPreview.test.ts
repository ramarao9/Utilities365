// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ retrieveEntity: vi.fn(), executeFetchPage: vi.fn() }))
vi.mock('@/lib/dataverse', () => mocks)
import { fetchEntityName, fetchPreview } from './fetchPreview'

describe('FetchXML preview', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.retrieveEntity.mockResolvedValue({ EntitySetName: 'accounts', PrimaryIdAttribute: 'accountid' })
    mocks.executeFetchPage.mockResolvedValue({ value: [{ accountid: '1' }] })
  })

  it('resolves metadata using the base entity and preserves the original query', async () => {
    const xml = "<fetch><entity alias='a' name='account'><link-entity name='contact'/></entity></fetch>"
    expect(await fetchPreview(xml)).toEqual({
      uniqueidattribute: 'accountid',
      logicalName: 'account',
      primarynameattribute: undefined,
      data: [{ accountid: '1' }],
      page: 1,
      pageSize: 5000,
      pageable: true,
      moreRecords: false,
      nextCookie: undefined
    })
    expect(mocks.executeFetchPage).toHaveBeenCalledWith('accounts', xml, undefined)
  })

  it('reports the primary name column for record links', async () => {
    mocks.retrieveEntity.mockResolvedValue({
      EntitySetName: 'accounts',
      PrimaryIdAttribute: 'accountid',
      PrimaryNameAttribute: 'name'
    })
    const result = await fetchPreview('<fetch><entity name="account"/></fetch>')
    expect(result.primarynameattribute).toBe('name')
    expect(mocks.retrieveEntity.mock.calls[0][1]).toContain('PrimaryNameAttribute')
  })

  it.each([
    '<fetch><entity name="account"></fetch>',
    '<entity name="account"/>',
    '<fetch><entity name="account"/><entity name="contact"/></fetch>',
    '<fetch><entity name="account\' or true"/></fetch>'
  ])('rejects invalid XML or entities', (xml) => {
    expect(() => fetchEntityName(xml)).toThrow()
  })

  it('reports incomplete metadata', async () => {
    mocks.retrieveEntity.mockResolvedValue({ LogicalName: 'account' })
    await expect(fetchPreview('<fetch><entity name="account"/></fetch>')).rejects.toThrow('Metadata')
  })

  it('omits etags without mutating returned records', async () => {
    const row = { accountid: '1', '@odata.etag': 'tag' }
    mocks.executeFetchPage.mockResolvedValue({ value: [row] })
    expect((await fetchPreview('<fetch><entity name="account"/></fetch>')).data).toEqual([{ accountid: '1' }])
    expect(row['@odata.etag']).toBe('tag')
  })

  it('requests later pages with the decoded paging cookie and reports more records', async () => {
    const cookie = encodeURIComponent(encodeURIComponent('<cookie page="1"><accountid last="{X}"/></cookie>'))
    mocks.executeFetchPage.mockResolvedValueOnce({
      value: [{ accountid: '1' }],
      '@Microsoft.Dynamics.CRM.morerecords': true,
      '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie': `<cookie pagenumber="2" pagingcookie="${cookie}" istracking="False" />`
    })
    const xml = '<fetch><entity name="account"/></fetch>'
    const first = await fetchPreview(xml)
    expect(first.moreRecords).toBe(true)
    expect(first.nextCookie).toBe('<cookie page="1"><accountid last="{X}"/></cookie>')
    expect(mocks.executeFetchPage).toHaveBeenLastCalledWith('accounts', xml, undefined)
    mocks.executeFetchPage.mockResolvedValueOnce({ value: [{ accountid: '2' }] })
    const second = await fetchPreview(xml, undefined, { page: 2, cookie: first.nextCookie })
    expect(second).toMatchObject({ page: 2, moreRecords: false, data: [{ accountid: '2' }] })
    const sent = new DOMParser().parseFromString(mocks.executeFetchPage.mock.lastCall![1], 'application/xml').documentElement
    expect(sent.getAttribute('page')).toBe('2')
    expect(sent.getAttribute('count')).toBe('5000')
    expect(sent.getAttribute('paging-cookie')).toBe(first.nextCookie)
  })

  it('honours a user page size and leaves self-paged or top queries alone', async () => {
    mocks.executeFetchPage.mockResolvedValue({ value: [], '@Microsoft.Dynamics.CRM.morerecords': true })
    expect(await fetchPreview('<fetch count="50"><entity name="account"/></fetch>')).toMatchObject({
      pageSize: 50,
      pageable: true,
      moreRecords: true
    })
    for (const xml of [
      '<fetch top="10"><entity name="account"/></fetch>',
      '<fetch page="3"><entity name="account"/></fetch>',
      '<fetch aggregate="true"><entity name="account"/></fetch>'
    ]) {
      expect(await fetchPreview(xml)).toMatchObject({ pageable: false, moreRecords: false })
      await expect(fetchPreview(xml, undefined, { page: 2 })).rejects.toThrow('manages its own paging')
    }
  })
})
