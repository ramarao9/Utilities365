import { retrieveAttribute, retrieveEntity, update } from '@/lib/dataverse'

export type StateTransitionAction = 'activate' | 'deactivate'
export type StateTransitionTarget = { statecode: number; statuscode: number }
export type StateTransitionCapability =
  | {
      supported: true
      logicalName: string
      entitySetName: string
      primaryIdAttribute: string
      targets: Record<StateTransitionAction, StateTransitionTarget>
    }
  | { supported: false; reason: string }

export type PreparedStateTransitionTargets = { ids: string[]; invalid: unknown[] }
export type StateTransitionProgress = { total: number; completed: number; succeeded: number; failed: number }
export type StateTransitionResult = {
  succeeded: string[]
  failed: { id: string; reason: string }[]
  notAttempted: string[]
  invalid: unknown[]
  cancelled: boolean
}

type Option = {
  Value?: unknown
  State?: unknown
  DefaultStatus?: unknown
  InvariantName?: unknown
  Label?: { UserLocalizedLabel?: { Label?: unknown } | null; LocalizedLabels?: { Label?: unknown }[] | null } | null
}
type Attribute = { IsValidForUpdate?: unknown; OptionSet?: { Options?: Option[] | null } | null }

const namePattern = /^[a-z][a-z0-9_]*$/i
const guidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function semantics(option: Option): StateTransitionAction | undefined {
  const classify = (value: unknown): StateTransitionAction | undefined => {
    if (typeof value !== 'string') return undefined
    const label = value.trim().toLowerCase()
    return label === 'active' ? 'activate' : label === 'inactive' ? 'deactivate' : undefined
  }
  const recognized = [
    classify(option.InvariantName),
    classify(option.Label?.UserLocalizedLabel?.Label),
    ...(option.Label?.LocalizedLabels ?? []).map((label) => classify(label.Label))
  ].filter((value): value is StateTransitionAction => value !== undefined)
  return new Set(recognized).size === 1 ? recognized[0] : undefined
}

/** Resolve the base table independently of joined rows and never infer state values from numbers. */
export async function resolveStateTransitions(logicalName: string): Promise<StateTransitionCapability> {
  if (!namePattern.test(logicalName)) return { supported: false, reason: 'Invalid base table logical name.' }
  try {
    const key = `LogicalName='${logicalName}'`
    const entity = await retrieveEntity(key, [
      'LogicalName',
      'EntitySetName',
      'PrimaryIdAttribute',
      'IsStateModelAware',
      'IsChildEntity',
      'IsActivity',
      'IsIntersect',
      'EnforceStateTransitions'
    ])
    if (
      typeof entity?.IsStateModelAware !== 'boolean' ||
      entity.IsChildEntity !== false ||
      entity.IsActivity !== false ||
      entity.IsIntersect !== false ||
      entity.EnforceStateTransitions !== false
    ) {
      return {
        supported: false,
        reason:
          'The table is unsupported, a child/activity/intersect table, uses enforced transitions, or its state-model metadata is incomplete.'
      }
    }
    if (
      typeof entity.LogicalName !== 'string' ||
      entity.LogicalName.toLowerCase() !== logicalName.toLowerCase() ||
      typeof entity.EntitySetName !== 'string' ||
      !namePattern.test(entity.EntitySetName) ||
      typeof entity.PrimaryIdAttribute !== 'string' ||
      !namePattern.test(entity.PrimaryIdAttribute)
    ) {
      return { supported: false, reason: 'Base table identity metadata is missing or invalid.' }
    }
    const [state, status] = (await Promise.all([
      retrieveAttribute(
        key,
        "LogicalName='statecode'",
        'Microsoft.Dynamics.CRM.StateAttributeMetadata',
        ['IsValidForUpdate'],
        [{ property: 'OptionSet' }]
      ),
      retrieveAttribute(
        key,
        "LogicalName='statuscode'",
        'Microsoft.Dynamics.CRM.StatusAttributeMetadata',
        ['IsValidForUpdate'],
        [{ property: 'OptionSet' }]
      )
    ])) as [Attribute, Attribute]
    const states = state?.OptionSet?.Options
    const statuses = status?.OptionSet?.Options
    if (
      state?.IsValidForUpdate !== true ||
      status?.IsValidForUpdate !== true ||
      !Array.isArray(states) ||
      !Array.isArray(statuses) ||
      states.length !== 2 ||
      statuses.length === 0 ||
      states.some((option) => !option || !integer(option.Value) || !integer(option.DefaultStatus)) ||
      statuses.some((option) => !option || !integer(option.Value) || !integer(option.State)) ||
      new Set(states.map((option) => option.Value)).size !== states.length ||
      new Set(statuses.map((option) => option.Value)).size !== statuses.length
    ) {
      return {
        supported: false,
        reason: 'State/status metadata is missing, invalid, not updateable, or has an unsupported state model.'
      }
    }
    const targets: Partial<Record<StateTransitionAction, StateTransitionTarget>> = {}
    for (const option of states) {
      const action = semantics(option)
      const matchingStatus = statuses.find((item) => item.Value === option.DefaultStatus && item.State === option.Value)
      if (!action || targets[action] || !matchingStatus) {
        return { supported: false, reason: 'Active/inactive labels or default status mappings are ambiguous or invalid.' }
      }
      targets[action] = { statecode: option.Value as number, statuscode: option.DefaultStatus as number }
    }
    if (
      !targets.activate ||
      !targets.deactivate ||
      statuses.some((item) => !states.some((stateOption) => item.State === stateOption.Value))
    ) {
      return { supported: false, reason: 'Active/inactive states or status mappings are ambiguous or invalid.' }
    }
    return {
      supported: true,
      logicalName: entity.LogicalName,
      entitySetName: entity.EntitySetName,
      primaryIdAttribute: entity.PrimaryIdAttribute,
      targets: { activate: targets.activate, deactivate: targets.deactivate }
    }
  } catch (error) {
    return { supported: false, reason: `Unable to retrieve state metadata (check permissions): ${message(error)}` }
  }
}

/** Prepare and count unique base IDs before the caller asks for confirmation. */
export function prepareStateTransitionTargets(values: readonly unknown[]): PreparedStateTransitionTargets {
  const ids = new Set<string>()
  const invalid: unknown[] = []
  for (const value of values) {
    if (typeof value !== 'string' || !guidPattern.test(value.trim())) {
      invalid.push(value)
      continue
    }
    const id = value.trim().toLowerCase()
    if (id === '00000000-0000-0000-0000-000000000000') invalid.push(value)
    else ids.add(id)
  }
  return { ids: [...ids], invalid }
}

/** Caller must confirm the action and prepared count before invoking this function. */
export async function executeStateTransition(
  capability: Extract<StateTransitionCapability, { supported: true }>,
  action: StateTransitionAction,
  values: readonly unknown[],
  options: { signal?: AbortSignal; onProgress?: (progress: StateTransitionProgress) => void } = {}
): Promise<StateTransitionResult> {
  const { ids, invalid } = prepareStateTransitionTargets(values)
  const result: StateTransitionResult = { succeeded: [], failed: [], notAttempted: [], invalid, cancelled: false }
  const progress = () => {
    try {
      options.onProgress?.({
        total: ids.length,
        completed: result.succeeded.length + result.failed.length,
        succeeded: result.succeeded.length,
        failed: result.failed.length
      })
    } catch (error) {
      console.error('Unable to report state-transition progress:', error)
    }
  }
  progress()
  if (invalid.length) {
    result.notAttempted = ids
    return result
  }
  for (let index = 0; index < ids.length; index++) {
    if (options.signal?.aborted) {
      result.cancelled = true
      result.notAttempted = ids.slice(index)
      break
    }
    const id = ids[index]
    try {
      const response: unknown = await update(id, capability.targets[action], capability.entitySetName)
      if (response !== true) throw new Error('Dataverse did not confirm the update.')
      result.succeeded.push(id)
    } catch (error) {
      result.failed.push({ id, reason: message(error) })
    }
    progress()
  }
  return result
}
