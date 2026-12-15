// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { countFetchRows, exportFetchRows, rowsToCsv } from './fetchAll'

const mocks = vi.hoisted(() => ({ retrieveEntity: vi.fn(), executeFetchPage: vi.fn() }))
vi.mock('@/lib/dataverse', () => mocks)

const query = '<fetch><entity name="account"><attribute name="name"/></entity></fetch>'
const more = '@Microsoft.Dynamics.CRM.morerecords'
const cookie = '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie'

beforeEach(() => {
  vi.resetAllMocks()
  mocks.retrieveEntity.mockImplementation(async (key: string) =>
    key.includes('contact')
      ? { EntitySetName: 'contacts', PrimaryIdAttribute: 'contactid' }
      : { EntitySetName: 'accounts', PrimaryIdAttribute: 'accountid' }
  )
})

describe('full FetchXML operations', () => {
  it('counts all pages and keeps join duplicates', async () => {
    const encoded = encodeURIComponent(encodeURIComponent('<cookie page="1"><accountid first="A&B" /></cookie>'))
    mocks.executeFetchPage
      .mockResolvedValueOnce({
        value: Array.from({ length: 500 }, () => ({ accountid: 'same' })),
        [more]: true,
        [cookie]: `<cookie pagingcookie="${encoded}" />`
      })
      .mockResolvedValueOnce({ value: [{ accountid: 'same' }] })
    const xml =
      '<fetch><entity name="account"><attribute name="name"/><link-entity name="contact" alias="c"><attribute name="fullname"/></link-entity></entity></fetch>'
    expect(await countFetchRows(xml)).toBe(501)
    const second = mocks.executeFetchPage.mock.calls[1][1] as string
    const doc = new DOMParser().parseFromString(second, 'application/xml')
    expect(doc.documentElement.getAttribute('paging-cookie')).toContain('A&B')
    expect(doc.querySelectorAll('attribute')).toHaveLength(1)
    expect(doc.querySelector('order[entityname="c"]')?.getAttribute('attribute')).toBe('contactid')
  })

  it('keeps top unpaged and rejects incomplete top responses', async () => {
    mocks.executeFetchPage.mockResolvedValueOnce({ value: [{ accountid: '1' }] })
    expect(await countFetchRows('<fetch top="1"><entity name="account"/></fetch>')).toBe(1)
    expect(mocks.executeFetchPage.mock.calls[0][1]).not.toMatch(/page=|count=/)
    mocks.executeFetchPage.mockResolvedValueOnce({ value: [{ accountid: '1' }], [more]: true })
    await expect(countFetchRows('<fetch top="5000"><entity name="account"/></fetch>')).rejects.toThrow('incomplete')
  })

  it('uses simple paging but refuses an incomplete 50,000 result', async () => {
    mocks.executeFetchPage.mockResolvedValue({ value: Array.from({ length: 500 }, () => ({})), [more]: true })
    await expect(countFetchRows(query)).rejects.toThrow('50,000')
    expect(mocks.executeFetchPage).toHaveBeenCalledTimes(100)
  })

  it('handles more than 5,000 simple-paged rows without retaining them for count', async () => {
    for (let page = 0; page < 11; page++) {
      mocks.executeFetchPage.mockResolvedValueOnce({ value: Array.from({ length: 500 }, () => ({})), [more]: page < 10 })
    }
    const progress = vi.fn()
    expect(await countFetchRows(query, { onProgress: progress })).toBe(5500)
    expect(progress).toHaveBeenLastCalledWith(5500)
  })

  it('probes a full simple page when the more-records annotation is absent', async () => {
    mocks.executeFetchPage
      .mockResolvedValueOnce({ value: Array.from({ length: 500 }, () => ({})) })
      .mockResolvedValueOnce({ value: [{}] })
    expect(await countFetchRows(query)).toBe(501)
    expect(mocks.executeFetchPage).toHaveBeenCalledTimes(2)
  })

  it('rejects unsafe projections and preserves errors and cancellation', async () => {
    await expect(countFetchRows('<fetch distinct="true"><entity name="account"/></fetch>')).rejects.toThrow('distinct')
    await expect(countFetchRows('<fetch aggregate="true"><entity name="account"/></fetch>')).rejects.toThrow('aggregate')
    await expect(countFetchRows('<fetch distinct="1"><entity name="account"/></fetch>')).rejects.toThrow('distinct')
    await expect(countFetchRows('<fetch><entity name="account"><link-entity name="contact"/></entity></fetch>')).rejects.toThrow(
      'aliases'
    )
    await expect(
      countFetchRows(
        '<fetch><entity name="account"><link-entity name="contact" alias="c"><order attribute="fullname"/></link-entity></entity></fetch>'
      )
    ).rejects.toThrow('orders')
    await expect(exportFetchRows('<fetch page="2"><entity name="account"/></fetch>')).rejects.toThrow('paging')
    mocks.executeFetchPage
      .mockResolvedValueOnce({ value: [{}], [more]: true })
      .mockRejectedValueOnce(new Error('permission denied'))
    await expect(exportFetchRows(query)).rejects.toThrow('permission denied')
    const controller = new AbortController()
    controller.abort()
    await expect(countFetchRows(query, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('does not complete or export after cancellation between pages', async () => {
    const controller = new AbortController()
    mocks.executeFetchPage.mockResolvedValue({ value: [{}], [more]: true })
    await expect(
      exportFetchRows(query, { signal: controller.signal, onProgress: () => controller.abort() })
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(mocks.executeFetchPage).toHaveBeenCalledTimes(1)
  })

  it('escapes CSV and neutralizes spreadsheet formulas', () => {
    expect(
      rowsToCsv([
        { name: 'café, "A"', value: ' =1+1' },
        { name: 'next\nline', value: '-10' }
      ])
    ).toBe('"name","value"\r\n"café, ""A""","\' =1+1"\r\n"next\nline","\'-10"')
  })
})
