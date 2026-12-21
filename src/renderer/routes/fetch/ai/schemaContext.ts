import { retrieveAttributes, retrieveEntity } from '@/lib/dataverse'
import { useSession } from '@/store/session'
import type { Relationship } from '../guidedFetch'

export type ChoiceOption = { value: number; label: string }

export type ColumnInfo = {
  name: string
  label?: string
  type: string
  options?: ChoiceOption[]
}

export type LookupInfo = {
  /** The lookup column on this table. */
  attribute: string
  /** The table it points to. */
  table: string
  label?: string
  relationship: Relationship
}

export type TableSchema = {
  table: string
  label?: string
  primaryId?: string
  primaryName?: string
  columns: ColumnInfo[]
  lookups: LookupInfo[]
}

type Label = { UserLocalizedLabel?: { Label?: string } | null } | null | undefined
const text = (label: Label) => label?.UserLocalizedLabel?.Label?.trim() || undefined

/** Column types the model can't usefully filter or show. */
const SKIPPED_TYPES = new Set(['Virtual', 'EntityName', 'CalendarRules', 'PartyList', 'ManagedProperty', 'File', 'Image'])

const CHOICE_CASTS = [
  'Microsoft.Dynamics.CRM.PicklistAttributeMetadata',
  'Microsoft.Dynamics.CRM.StateAttributeMetadata',
  'Microsoft.Dynamics.CRM.StatusAttributeMetadata'
]

const cache = new Map<string, Promise<TableSchema>>()

const cacheKey = (table: string) => `${useSession.getState().connection?.id ?? ''}|${table}`

export function clearSchemaCache(): void {
  cache.clear()
}

/** Columns, choice options and many-to-one lookups of a table. Cached per connection. */
export function loadTableSchema(table: string): Promise<TableSchema> {
  if (!/^[a-z][a-z0-9_]*$/i.test(table)) return Promise.reject(new Error('Invalid table logical name.'))
  const key = cacheKey(table)
  let pending = cache.get(key)
  if (!pending) {
    pending = fetchTableSchema(table)
    cache.set(key, pending)
    pending.catch(() => cache.delete(key))
  }
  return pending
}

async function fetchTableSchema(table: string): Promise<TableSchema> {
  const entityKey = `LogicalName='${table}'`
  const [attributes, entity, ...choices] = await Promise.all([
    retrieveAttributes(entityKey, undefined, ['LogicalName', 'DisplayName', 'AttributeType', 'IsValidForRead', 'AttributeOf']),
    retrieveEntity(
      entityKey,
      ['LogicalName', 'DisplayName', 'PrimaryIdAttribute', 'PrimaryNameAttribute'],
      [{ property: 'ManyToOneRelationships' }]
    ),
    ...CHOICE_CASTS.map((cast) =>
      retrieveAttributes(entityKey, cast, ['LogicalName'], undefined, [{ property: 'OptionSet' }]).catch(() => ({ value: [] }))
    )
  ])

  const options = new Map<string, ChoiceOption[]>()
  for (const response of choices) {
    for (const item of (response as { value?: unknown[] }).value ?? []) {
      const attr = item as { LogicalName?: string; OptionSet?: { Options?: { Value?: number; Label?: Label }[] } }
      if (!attr.LogicalName) continue
      const list = (attr.OptionSet?.Options ?? [])
        .filter((option) => typeof option.Value === 'number')
        .map((option) => ({ value: option.Value!, label: text(option.Label) ?? String(option.Value) }))
      options.set(attr.LogicalName, list)
    }
  }

  const columns: ColumnInfo[] = []
  for (const item of (attributes as { value?: unknown[] }).value ?? []) {
    const attr = item as {
      LogicalName?: string
      DisplayName?: Label
      AttributeType?: string
      IsValidForRead?: boolean
      AttributeOf?: string | null
    }
    if (!attr.LogicalName || attr.IsValidForRead === false || attr.AttributeOf) continue
    const type = attr.AttributeType ?? 'String'
    if (SKIPPED_TYPES.has(type)) continue
    columns.push({ name: attr.LogicalName, label: text(attr.DisplayName), type, options: options.get(attr.LogicalName) })
  }
  columns.sort((a, b) => a.name.localeCompare(b.name))

  const meta = entity as {
    DisplayName?: Label
    PrimaryIdAttribute?: string
    PrimaryNameAttribute?: string
    ManyToOneRelationships?: Relationship[]
  }
  const labelOf = new Map(columns.map((column) => [column.name, column.label]))
  const seen = new Set<string>()
  const lookups: LookupInfo[] = []
  for (const relationship of meta.ManyToOneRelationships ?? []) {
    const attribute = relationship.ReferencingAttribute
    // Polymorphic lookups (owner, customer) have one relationship per target; keep them all but skip exact repeats.
    const id = `${attribute}->${relationship.ReferencedEntity}`
    if (!attribute || !relationship.ReferencedEntity || seen.has(id) || !labelOf.has(attribute)) continue
    seen.add(id)
    lookups.push({ attribute, table: relationship.ReferencedEntity, label: labelOf.get(attribute), relationship })
  }
  lookups.sort((a, b) => a.attribute.localeCompare(b.attribute) || a.table.localeCompare(b.table))

  return {
    table,
    label: text(meta.DisplayName),
    primaryId: meta.PrimaryIdAttribute,
    primaryName: meta.PrimaryNameAttribute,
    columns,
    lookups
  }
}

const STOP_WORDS = new Set(
  'a an and are as at be by for from get give has have i in is it list me of on or show that the their them these this those to was were what where which who with all any my our only please find records record rows row'.split(
    ' '
  )
)

/** Crude stemming: enough to match "accounts" to "account" and "created" to "create". */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 4 && (word.endsWith('ing') || word.endsWith('ed'))) return word.replace(/(ing|ed)$/, '')
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

export function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map(stem)
}

/** Splits a logical name like `primarycontactid` or `new_firstname` into useful pieces. */
function nameTokens(name: string): string[] {
  const parts = name.toLowerCase().split('_')
  const tokens = new Set(parts.map(stem))
  const whole = parts[parts.length - 1]
  if (whole.endsWith('id')) tokens.add(stem(whole.slice(0, -2)))
  if (whole.endsWith('code')) tokens.add(stem(whole.slice(0, -4)))
  return [...tokens].filter(Boolean)
}

function matches(words: string[], candidates: string[]): number {
  let score = 0
  for (const word of words) {
    for (const candidate of candidates) {
      if (candidate === word) score += 3
      else if (word.length >= 4 && (candidate.includes(word) || (candidate.length >= 4 && word.includes(candidate)))) score += 1
    }
  }
  return score
}

const ALWAYS = ['statecode', 'statuscode', 'createdon', 'modifiedon', 'ownerid']

/** The columns most relevant to a request: key columns plus the best keyword matches, capped. */
export function rankColumns(schema: TableSchema, request: string, limit = 60): ColumnInfo[] {
  const words = tokenize(request)
  const scored = schema.columns.map((column) => {
    let score = matches(words, [...nameTokens(column.name), ...tokenize(column.label ?? '')])
    // A request mentioning a choice label ("industry is Accounting") should surface that column.
    if (column.options)
      score += Math.min(
        4,
        matches(
          words,
          column.options.flatMap((option) => tokenize(option.label))
        )
      )
    if (column.name === schema.primaryName || column.name === schema.primaryId) score += 100
    else if (ALWAYS.includes(column.name)) score += 50
    return { column, score }
  })
  return scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.column.name.localeCompare(b.column.name))
    .slice(0, limit)
    .map((item) => item.column)
}

/** Lookups worth offering for a request: those mentioned first, then common ones, capped. */
export function rankLookups(schema: TableSchema, request: string, limit = 25): (LookupInfo & { score: number })[] {
  const words = tokenize(request)
  return schema.lookups
    .map((lookup) => ({
      ...lookup,
      score: matches(words, [...nameTokens(lookup.attribute), ...nameTokens(lookup.table), ...tokenize(lookup.label ?? '')])
    }))
    .sort((a, b) => b.score - a.score || a.attribute.localeCompare(b.attribute))
    .slice(0, limit)
}

const MAX_OPTIONS = 40
const MAX_OTHER_COLUMNS = 200

/** Bookkeeping columns nobody asks for by name; leaving them out keeps the prompt short. */
const SYSTEM_COLUMNS = new Set([
  'versionnumber',
  'importsequencenumber',
  'overriddencreatedon',
  'timezoneruleversionnumber',
  'utcconversiontimezonecode',
  'exchangerate',
  'transactioncurrencyid',
  'processid',
  'stageid',
  'traversedpath',
  'owningbusinessunit',
  'owninguser',
  'owningteam',
  'createdonbehalfby',
  'modifiedonbehalfby'
])

export const isSystemColumn = (name: string) =>
  SYSTEM_COLUMNS.has(name) ||
  name.endsWith('_base') ||
  /^address\d_(addressid|addresstypecode|shippingmethodcode|freighttermscode|utcoffset|latitude|longitude)$/.test(name)

function describeColumn(column: ColumnInfo): string {
  const parts = [column.name, column.label ?? '-', column.type]
  if (column.options?.length) {
    const shown = column.options.slice(0, MAX_OPTIONS).map((option) => `${option.value}=${option.label}`)
    if (column.options.length > MAX_OPTIONS) shown.push('…')
    parts.push(`choices: ${shown.join('; ')}`)
  }
  return parts.join(' | ')
}

export type PromptContext = {
  text: string
  /** Related tables whose columns were included, keyed by lookup column. */
  related: Record<string, TableSchema>
}

/**
 * Compact description of the base table (and up to two related tables the request mentions)
 * for the model. Only names, labels, types and choice labels — no record data.
 */
export async function buildPromptContext(schema: TableSchema, request: string): Promise<PromptContext> {
  const lines: string[] = []
  lines.push(
    `Table: ${schema.table}${schema.label ? ` (${schema.label})` : ''}. Primary key: ${schema.primaryId ?? 'unknown'}. Primary name column: ${schema.primaryName ?? 'none'}.`
  )
  lines.push('Columns (logical name | label | type | choices):')
  const ranked = rankColumns(schema, request, 40)
  for (const column of ranked) lines.push(describeColumn(column))
  // Names of the remaining columns let the model map words like a city name to "address1_city".
  const shown = new Set(ranked.map((column) => column.name))
  const others = schema.columns
    .filter((column) => !shown.has(column.name) && !isSystemColumn(column.name))
    .slice(0, MAX_OTHER_COLUMNS)
  if (others.length) {
    lines.push('', 'Other columns (logical name (label)):')
    lines.push(others.map((column) => (column.label ? `${column.name} (${column.label})` : column.name)).join(', '))
  }

  const lookups = rankLookups(schema, request)
  const related: Record<string, TableSchema> = {}
  if (lookups.length) {
    lines.push('', 'Lookups you can join (lookup column -> related table):')
    for (const lookup of lookups) lines.push(`${lookup.attribute} -> ${lookup.table}${lookup.label ? ` (${lookup.label})` : ''}`)

    const mentioned = lookups.filter((lookup) => lookup.score > 0).slice(0, 2)
    const loaded = await Promise.allSettled(mentioned.map((lookup) => loadTableSchema(lookup.table)))
    mentioned.forEach((lookup, index) => {
      const result = loaded[index]
      if (result.status !== 'fulfilled') return
      related[lookup.attribute] = result.value
      lines.push('', `Columns of ${lookup.table} (join with lookup ${lookup.attribute}):`)
      for (const column of rankColumns(result.value, request, 15)) lines.push(describeColumn(column))
    })
  }
  return { text: lines.join('\n'), related }
}
