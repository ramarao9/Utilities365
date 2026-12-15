import { beforeEach, describe, expect, it, vi } from 'vitest'
import { executeStateTransition, prepareStateTransitionTargets, resolveStateTransitions } from './stateTransitions'
import { retrieveAttribute, retrieveEntity, update } from '@/lib/dataverse'

vi.mock('@/lib/dataverse', () => ({
  retrieveEntity: vi.fn(),
  retrieveAttribute: vi.fn(),
  update: vi.fn()
}))

const first = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const second = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const third = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const confirmed = true
const unconfirmed = false
const entity = {
  LogicalName: 'example',
  EntitySetName: 'examples',
  PrimaryIdAttribute: 'exampleid',
  IsStateModelAware: true,
  IsChildEntity: false,
  IsActivity: false,
  IsIntersect: false,
  EnforceStateTransitions: false
}
const state = {
  IsValidForUpdate: true,
  OptionSet: {
    Options: [
      { Value: 7, InvariantName: 'Active', DefaultStatus: 42, Label: { UserLocalizedLabel: { Label: 'Actif' } } },
      { Value: 3, DefaultStatus: 99, Label: { LocalizedLabels: [{ Label: 'Inactive' }] } }
    ]
  }
}
const status = {
  IsValidForUpdate: true,
  OptionSet: {
    Options: [
      { Value: 42, State: 7 },
      { Value: 43, State: 7 },
      { Value: 99, State: 3 }
    ]
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(retrieveEntity).mockResolvedValue(entity)
  vi.mocked(retrieveAttribute).mockImplementation(async (_entity, attribute) =>
    attribute.includes('statecode') ? structuredClone(state) : structuredClone(status)
  )
  vi.mocked(update).mockResolvedValue(confirmed)
})

async function capability() {
  const result = await resolveStateTransitions('example')
  if (!result.supported) throw new Error(result.reason)
  return result
}

describe('state transition metadata', () => {
  it('resolves semantic states and their default statuses from cast metadata', async () => {
    const result = await capability()
    expect(result.targets).toEqual({ activate: { statecode: 7, statuscode: 42 }, deactivate: { statecode: 3, statuscode: 99 } })
    expect(retrieveAttribute).toHaveBeenCalledWith(
      "LogicalName='example'",
      "LogicalName='statecode'",
      'Microsoft.Dynamics.CRM.StateAttributeMetadata',
      ['IsValidForUpdate'],
      [{ property: 'OptionSet' }]
    )
    expect(retrieveAttribute).toHaveBeenCalledWith(
      "LogicalName='example'",
      "LogicalName='statuscode'",
      'Microsoft.Dynamics.CRM.StatusAttributeMetadata',
      ['IsValidForUpdate'],
      [{ property: 'OptionSet' }]
    )
  })

  it('supports ordinary state updates when custom state transitions are not supported', async () => {
    vi.mocked(retrieveEntity).mockResolvedValue({ ...entity, IsStateModelAware: false })
    expect((await capability()).targets).toEqual({
      activate: { statecode: 7, statuscode: 42 },
      deactivate: { statecode: 3, statuscode: 99 }
    })
  })

  it.each([
    { ...entity, IsChildEntity: true },
    { ...entity, IsStateModelAware: null },
    { ...entity, IsActivity: true },
    { ...entity, EnforceStateTransitions: true },
    { ...entity, IsStateModelAware: false, EnforceStateTransitions: true },
    { ...entity, IsIntersect: true },
    { ...entity, IsChildEntity: null }
  ])('disables unsupported and incomplete table metadata', async (value) => {
    vi.mocked(retrieveEntity).mockResolvedValue(value)
    expect(await resolveStateTransitions('example')).toMatchObject({ supported: false, reason: expect.any(String) })
    expect(retrieveAttribute).not.toHaveBeenCalled()
  })

  it('disables conflicting labels, missing defaults, and inconsistent statuses', async () => {
    const conflict = structuredClone(state)
    conflict.OptionSet.Options[0].Label = { UserLocalizedLabel: { Label: 'Inactive' } }
    vi.mocked(retrieveAttribute).mockImplementation(async (_entity, attribute) =>
      attribute.includes('statecode') ? conflict : structuredClone(status)
    )
    expect(await resolveStateTransitions('example')).toMatchObject({
      supported: false,
      reason: expect.stringMatching(/ambiguous/i)
    })
    const invalid = structuredClone(status)
    invalid.OptionSet.Options[2].State = 7
    vi.mocked(retrieveAttribute).mockImplementation(async (_entity, attribute) =>
      attribute.includes('statecode') ? structuredClone(state) : invalid
    )
    expect(await resolveStateTransitions('example')).toMatchObject({
      supported: false,
      reason: expect.stringMatching(/invalid/i)
    })
  })

  it('reports metadata permissions and rejects unsafe entity names', async () => {
    vi.mocked(retrieveEntity).mockRejectedValue(new Error('403 Forbidden'))
    expect(await resolveStateTransitions('example')).toMatchObject({
      supported: false,
      reason: expect.stringContaining('403 Forbidden')
    })
    expect(await resolveStateTransitions("example')/other")).toMatchObject({ supported: false })
  })

  it('disables missing or non-updateable option metadata', async () => {
    vi.mocked(retrieveAttribute).mockResolvedValue({ IsValidForUpdate: false, OptionSet: null })
    expect(await resolveStateTransitions('example')).toMatchObject({
      supported: false,
      reason: expect.stringMatching(/metadata/i)
    })
  })
})

describe('bulk state transitions', () => {
  it('deduplicates case-insensitively and uses the selected default status', async () => {
    const resolved = await capability()
    const progress = vi.fn()
    const result = await executeStateTransition(resolved, 'deactivate', [first, first.toUpperCase(), second], {
      onProgress: progress
    })
    expect(result).toEqual({ succeeded: [first, second], failed: [], notAttempted: [], invalid: [], cancelled: false })
    expect(update).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenCalledWith(first, { statecode: 3, statuscode: 99 }, 'examples')
    expect(progress).toHaveBeenLastCalledWith({ total: 2, completed: 2, succeeded: 2, failed: 0 })
  })

  it('refuses the whole selection when any ID is missing or invalid', async () => {
    const values = [first, '', undefined, '00000000-0000-0000-0000-000000000000']
    expect(prepareStateTransitionTargets(values)).toEqual({ ids: [first], invalid: values.slice(1) })
    expect(await executeStateTransition(await capability(), 'activate', values)).toMatchObject({
      succeeded: [],
      notAttempted: [first],
      invalid: values.slice(1)
    })
    expect(update).not.toHaveBeenCalled()
  })

  it('reports API errors and unconfirmed responses as failures and continues', async () => {
    const resolved = await capability()
    vi.mocked(update)
      .mockRejectedValueOnce(new Error('403 Forbidden'))
      .mockResolvedValueOnce(unconfirmed)
      .mockResolvedValueOnce(confirmed)
    const result = await executeStateTransition(resolved, 'activate', [first, second, third])
    expect(result.succeeded).toEqual([third])
    expect(result.failed).toEqual([
      { id: first, reason: '403 Forbidden' },
      { id: second, reason: 'Dataverse did not confirm the update.' }
    ])
    expect(result.notAttempted).toEqual([])
  })

  it('stops between requests, reports the completed request and remaining IDs', async () => {
    const resolved = await capability()
    const controller = new AbortController()
    vi.mocked(update).mockImplementationOnce(async () => {
      controller.abort()
      return confirmed
    })
    const result = await executeStateTransition(resolved, 'activate', [first, second, third], { signal: controller.signal })
    expect(result).toEqual({ succeeded: [first], failed: [], notAttempted: [second, third], invalid: [], cancelled: true })
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('does not send requests when already cancelled', async () => {
    const resolved = await capability()
    const controller = new AbortController()
    controller.abort()
    expect(await executeStateTransition(resolved, 'activate', [first, second], { signal: controller.signal })).toEqual({
      succeeded: [],
      failed: [],
      notAttempted: [first, second],
      invalid: [],
      cancelled: true
    })
    expect(update).not.toHaveBeenCalled()
  })
})
