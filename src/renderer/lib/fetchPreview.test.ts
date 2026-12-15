// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ retrieveEntity: vi.fn(), executeFetchXml: vi.fn() }))
vi.mock('@/lib/dataverse', () => mocks)
import { fetchEntityName, fetchPreview } from './fetchPreview'

describe('FetchXML preview', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.retrieveEntity.mockResolvedValue({ EntitySetName: 'accounts', PrimaryIdAttribute: 'accountid' })
    mocks.executeFetchXml.mockResolvedValue({ value: [{ accountid: '1' }] })
  })

  it('resolves metadata using the base entity and preserves the original query', async () => {
    const xml = "<fetch><entity alias='a' name='account'><link-entity name='contact'/></entity></fetch>"
    expect(await fetchPreview(xml)).toEqual({ uniqueidattribute: 'accountid', data: [{ accountid: '1' }] })
    expect(mocks.executeFetchXml).toHaveBeenCalledWith('accounts', xml, undefined)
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
    mocks.executeFetchXml.mockResolvedValue({ value: [row] })
    expect((await fetchPreview('<fetch><entity name="account"/></fetch>')).data).toEqual([{ accountid: '1' }])
    expect(row['@odata.etag']).toBe('tag')
  })
})
