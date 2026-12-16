import { retrieveAttributes, retrieveEntity, retrieveEntitites } from '@/lib/dataverse'

export function friendlyTableName(logicalName: string, label?: string | null): string {
  const display = label?.trim()
  return display ? `${display} (${logicalName})` : logicalName
}

export async function fetchFriendlyNames(names: string[]): Promise<{ labels: Record<string, string>; unavailable: boolean }> {
  const unique = [...new Set(names)]
  const results = await Promise.allSettled(
    unique.map(async (name) => {
      if (!/^[a-z][a-z0-9_]*$/i.test(name)) throw new Error('Invalid table logical name.')
      return retrieveEntity(`LogicalName='${name}'`, ['LogicalName', 'DisplayName'])
    })
  )
  const labels: Record<string, string> = {}
  let unavailable = false
  for (let i = 0; i < unique.length; i++) {
    const result = results[i]
    if (result.status === 'rejected') {
      unavailable = true
      continue
    }

    const value = result.value as { DisplayName?: { UserLocalizedLabel?: { Label?: string } } } | null | undefined
    const label = value?.DisplayName?.UserLocalizedLabel?.Label
    if (label) labels[unique[i]] = label
  }
  return { labels, unavailable }
}

export async function fetchRelatedTableNames(names: string[]): Promise<{ labels: Record<string, string>; unavailable: boolean }> {
  const unique = [...new Set(names)]
  const labels: Record<string, string> = {}
  let unavailable = false
  for (let i = 0; i < unique.length; i += 25) {
    const batch = unique.slice(i, i + 25)
    if (batch.some((name) => !/^[a-z][a-z0-9_]*$/i.test(name))) {
      unavailable = true
      continue
    }
    try {
      const response = await retrieveEntitites(
        ['LogicalName', 'DisplayName'],
        batch.map((name) => `LogicalName eq '${name}'`).join(' or ')
      )
      for (const item of response.value as {
        LogicalName?: string
        DisplayName?: { UserLocalizedLabel?: { Label?: string } }
      }[]) {
        const label = item.DisplayName?.UserLocalizedLabel?.Label
        if (item.LogicalName && label) labels[item.LogicalName] = label
      }
    } catch {
      unavailable = true
    }
  }
  return { labels, unavailable }
}

export type TableInfo = {
  logicalName: string
  displayName?: string
  label: string
  primaryId?: string
  primaryName?: string
}

/** Every table available to Advanced Find, sorted by display name (logical name when unlabelled). */
export async function fetchAllTables(): Promise<TableInfo[]> {
  const response = await retrieveEntitites(
    ['LogicalName', 'DisplayName', 'PrimaryIdAttribute', 'PrimaryNameAttribute'],
    'IsValidForAdvancedFind eq true'
  )
  return (
    response.value as {
      LogicalName?: string
      DisplayName?: { UserLocalizedLabel?: { Label?: string } }
      PrimaryIdAttribute?: string | null
      PrimaryNameAttribute?: string | null
    }[]
  )
    .filter((item) => item.LogicalName && /^[a-z][a-z0-9_]*$/i.test(item.LogicalName))
    .map((item) => ({
      logicalName: item.LogicalName!,
      displayName: item.DisplayName?.UserLocalizedLabel?.Label?.trim() || undefined,
      label: friendlyTableName(item.LogicalName!, item.DisplayName?.UserLocalizedLabel?.Label),
      primaryId: item.PrimaryIdAttribute ?? undefined,
      primaryName: item.PrimaryNameAttribute ?? undefined
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
}

export type NameMode = 'friendly' | 'logical'
export type AttributeLabels = Record<string, Record<string, string>>

const attributeLabelCache = new Map<string, Record<string, string>>()

/** Column display names for each table, cached for the session. Failed tables are retried next time. */
export async function fetchAttributeLabels(entities: string[]): Promise<{ labels: AttributeLabels; unavailable: boolean }> {
  const unique = [...new Set(entities)]
  const labels: AttributeLabels = {}
  let unavailable = false
  await Promise.all(
    unique.map(async (entity) => {
      const cached = attributeLabelCache.get(entity)
      if (cached) {
        labels[entity] = cached
        return
      }
      try {
        if (!/^[a-z][a-z0-9_]*$/i.test(entity)) throw new Error('Invalid table logical name.')
        const response = await retrieveAttributes(`LogicalName='${entity}'`, undefined, ['LogicalName', 'DisplayName'])
        const map: Record<string, string> = {}
        for (const item of response.value as {
          LogicalName?: string
          DisplayName?: { UserLocalizedLabel?: { Label?: string } }
        }[]) {
          const label = item.DisplayName?.UserLocalizedLabel?.Label?.trim()
          if (item.LogicalName && label) map[item.LogicalName] = label
        }
        attributeLabelCache.set(entity, map)
        labels[entity] = map
      } catch {
        unavailable = true
      }
    })
  )
  return { labels, unavailable }
}

/** Test hook: forget cached column labels. */
export function clearAttributeLabelCache() {
  attributeLabelCache.clear()
}

/** `Display Name (logical)` in friendly mode when a label is known, otherwise the logical name. */
export function columnOptionLabel(name: string, label: string | undefined, mode: NameMode) {
  return mode === 'friendly' && label ? `${label} (${name})` : name
}

export type ColumnLabelContext = {
  base: string
  /** link-entity alias → table logical name */
  aliases: Record<string, string>
  /** Column aliases the user chose in the XML; shown verbatim. */
  columnAliases: Set<string>
  labels: AttributeLabels
}

/**
 * Friendly header for an OData result key. Handles plain columns, `_lookup_value`, linked columns
 * (`alias.column` or `alias_x002e_column`) and annotation suffixes; falls back to the key.
 */
export function resultColumnLabel(key: string, context: ColumnLabelContext): string {
  const at = key.indexOf('@')
  const core = at >= 0 ? key.slice(0, at) : key
  const annotation =
    at >= 0
      ? key
          .slice(at + 1)
          .split('.')
          .pop()
      : undefined
  const resolve = (): string | undefined => {
    if (context.columnAliases.has(core)) return core
    const linked = core.match(/^([a-z][a-z0-9_]*?)(?:\.|_x002e_)([a-z0-9_]+)$/i)
    if (linked && context.aliases[linked[1]]) {
      const column = linked[2].replace(/^_(.+)_value$/, '$1')
      const label = context.labels[context.aliases[linked[1]]]?.[column]
      return label ? `${label} (${linked[1]})` : undefined
    }
    const column = core.replace(/^_(.+)_value$/, '$1')
    return context.labels[context.base]?.[column]
  }
  const label = resolve()
  if (!label) return key
  return annotation ? `${label} (${annotation})` : label
}
