import { describe, expect, it, vi } from 'vitest'
import { normalizeGuid, searchGuid, toSearchableEntities, type SearchableEntity } from './search'

const entity = (n: number, set = `e${n}s`): SearchableEntity => ({
  displayName: `E${n}`,
  logicalName: `e${n}`,
  entitySetName: set,
  primaryIdAttribute: `e${n}id`,
  primaryNameAttribute: 'name'
})

describe('normalizeGuid', () => {
  it('accepts plain and braced GUIDs', () => {
    expect(normalizeGuid(' 0F8FAD5B-D9CB-469F-A165-70867728950E ')).toBe('0f8fad5b-d9cb-469f-a165-70867728950e')
    expect(normalizeGuid('{0f8fad5b-d9cb-469f-a165-70867728950e}')).toBe('0f8fad5b-d9cb-469f-a165-70867728950e')
  })

  it('rejects anything that could change the OData filter', () => {
    expect(normalizeGuid('0f8fad5b-d9cb-469f-a165-70867728950e or 1 eq 1')).toBeNull()
    expect(normalizeGuid('abc')).toBeNull()
  })
})

describe('searchGuid', () => {
  const guid = '0f8fad5b-d9cb-469f-a165-70867728950e'

  it('matches by request position (works for irregular plurals like opportunities)', async () => {
    const entities = [entity(1), entity(2, 'opportunities'), entity(3)]
    const runBatch = vi.fn(async () => [{ value: [] }, { value: [{ e2id: guid, name: 'Big deal' }] }, { value: [] }])
    const match = await searchGuid(guid, entities, runBatch, vi.fn())
    expect(match).toEqual({ entity: entities[1], id: guid, name: 'Big deal' })
    expect((runBatch.mock.calls[0] as unknown as [unknown[]])[0][1]).toMatchObject({
      collection: 'opportunities',
      filter: `e2id eq ${guid}`
    })
  })

  it('stops after the batch that found a match', async () => {
    const entities = Array.from({ length: 10 }, (_, i) => entity(i))
    const runBatch = vi.fn(async (reqs: unknown[]) =>
      reqs.map((_, i) => ({ value: runBatch.mock.calls.length === 1 && i === 0 ? [{ e0id: guid, name: 'x' }] : [] }))
    )
    await searchGuid(guid, entities, runBatch, vi.fn(), { batchSize: 2, concurrency: 1 })
    expect(runBatch).toHaveBeenCalledTimes(1)
  })

  it('retries a failed batch table by table', async () => {
    const entities = [entity(1), entity(2)]
    const runBatch = vi.fn(async () => {
      throw new Error('403 on e1')
    })
    const runSingle = vi.fn(async (req: { collection?: string }) => {
      if (req.collection === 'e1s') throw new Error('403')
      return { value: [{ e2id: guid, name: 'found' }] }
    })
    const match = await searchGuid(guid, entities, runBatch, runSingle)
    expect(match?.entity.logicalName).toBe('e2')
  })

  it('returns null when nothing matches', async () => {
    const match = await searchGuid(guid, [entity(1)], async () => [{ value: [] }], vi.fn())
    expect(match).toBeNull()
  })
})

describe('toSearchableEntities', () => {
  it('filters out non-searchable tables and sorts by display name', () => {
    const list = toSearchableEntities([
      {
        LogicalName: 'b',
        EntitySetName: 'bs',
        PrimaryIdAttribute: 'bid',
        PrimaryNameAttribute: 'name',
        OwnershipType: 'UserOwned',
        IsCustomizable: { Value: true },
        DisplayName: { UserLocalizedLabel: { Label: 'Beta' } }
      },
      {
        LogicalName: 'a',
        EntitySetName: 'as',
        PrimaryIdAttribute: 'aid',
        PrimaryNameAttribute: 'name',
        OwnershipType: 'OrganizationOwned',
        IsCustomizable: { Value: true },
        DisplayName: { LocalizedLabels: [{ Label: 'Alpha' }] }
      },
      {
        LogicalName: 'v',
        EntitySetName: 'vs',
        PrimaryIdAttribute: 'vid',
        PrimaryNameAttribute: 'name',
        OwnershipType: 'UserOwned',
        IsCustomizable: { Value: true },
        ExternalName: 'ext'
      },
      {
        LogicalName: 'n',
        EntitySetName: 'ns',
        PrimaryIdAttribute: 'nid',
        PrimaryNameAttribute: 'name',
        OwnershipType: 'None',
        IsCustomizable: { Value: true }
      }
    ])
    expect(list.map((e) => e.logicalName)).toEqual(['a', 'b'])
  })
})
