import { formatFetchXml } from '../formatFetchXml'
import { addColumns, addCondition, addFilterGroup, addRelationship, serialize, starterFetch, uniqueAlias } from '../guidedFetch'
import { conditionOperators, operatorKind } from '../operators'
import { normalizeOperator, type QuerySpec, type SpecCondition, type SpecFilter } from './querySpec'
import type { ColumnInfo, TableSchema } from './schemaContext'

export type BuildResult = {
  xml: string
  /** Problems the model should fix (sent back in a repair turn). */
  errors: string[]
}

const NUMERIC_TYPES = new Set(['Integer', 'BigInt', 'Decimal', 'Double', 'Money'])
const CHOICE_TYPES = new Set(['Picklist', 'State', 'Status'])
const REFERENCE_TYPES = new Set(['Lookup', 'Owner', 'Customer', 'Uniqueidentifier'])
const GUID = /^[{(]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[)}]?$/i
const DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/
const MAX_FILTER_DEPTH = 3

const asText = (value: unknown) => (typeof value === 'boolean' ? (value ? '1' : '0') : String(value).trim())

/** The condition's values; a comma-separated string counts as several values only for list operators. */
function listValues(condition: SpecCondition, splitCommas: boolean): string[] {
  const raw = condition.values ?? condition.value
  if (raw === undefined || raw === null) return []
  const items = Array.isArray(raw) ? raw : splitCommas && typeof raw === 'string' ? raw.split(',') : [raw]
  return items.map(asText).filter((item) => item !== '')
}

/** Choice label or number → option value, or null when it matches nothing. */
function choiceValue(column: ColumnInfo, raw: string): string | null {
  const options = column.options ?? []
  if (/^-?\d+$/.test(raw)) return options.length && !options.some((option) => String(option.value) === raw) ? null : raw
  const label = raw.toLowerCase()
  const match =
    options.find((option) => option.label.toLowerCase() === label) ??
    options.find((option) => option.label.toLowerCase().startsWith(label))
  return match ? String(match.value) : null
}

function choiceList(column: ColumnInfo) {
  const shown = (column.options ?? []).slice(0, 12).map((option) => `${option.value}=${option.label}`)
  return shown.length ? ` Valid values: ${shown.join(', ')}${(column.options?.length ?? 0) > 12 ? ', …' : ''}.` : ''
}

/** Checks and converts one value for a column. Returns the FetchXML value or an error message. */
function convertValue(column: ColumnInfo, operator: string, raw: string): { value: string } | { error: string } {
  if (CHOICE_TYPES.has(column.type)) {
    const value = choiceValue(column, raw)
    return value === null ? { error: `"${raw}" is not a choice of ${column.name}.${choiceList(column)}` } : { value }
  }
  if (column.type === 'Boolean') {
    const lower = raw.toLowerCase()
    if (['1', 'true', 'yes'].includes(lower)) return { value: '1' }
    if (['0', 'false', 'no'].includes(lower)) return { value: '0' }
    return { error: `${column.name} is yes/no; use 1 or 0, not "${raw}".` }
  }
  if (NUMERIC_TYPES.has(column.type) && !['like', 'not-like', 'begins-with', 'ends-with'].includes(operator)) {
    const cleaned = raw.replace(/[,\s$€£]/g, '')
    return /^-?\d+(\.\d+)?$/.test(cleaned) ? { value: cleaned } : { error: `${column.name} is a number; "${raw}" is not.` }
  }
  if (column.type === 'DateTime') {
    return DATE.test(raw)
      ? { value: raw }
      : {
          error: `${column.name} is a date; write "${raw}" as YYYY-MM-DD or use a date operator such as this-year or last-x-days.`
        }
  }
  if (REFERENCE_TYPES.has(column.type)) {
    return GUID.test(raw)
      ? { value: raw.replace(/[{}()]/g, '') }
      : {
          error: `${column.name} is a lookup and needs a record id, not "${raw}". To match by name, add a link on lookup ${column.name} and filter the related table's name column instead.`
        }
  }
  return { value: raw }
}

type Target = { key: string; schema: TableSchema }

function addConditionTo(xml: string, target: Target, condition: SpecCondition, groupPath: number[], errors: string[]): string {
  const where = target.key ? ` on ${target.schema.table} (link ${target.key})` : ''
  const column = target.schema.columns.find((item) => item.name.toLowerCase() === condition.attribute.trim().toLowerCase())
  if (!column) {
    errors.push(`Unknown column "${condition.attribute}"${where}. Use only columns from the list.`)
    return xml
  }
  const { operator } = normalizeOperator(condition.operator)
  if (!conditionOperators.some((item) => item.value === operator)) {
    errors.push(`Unsupported operator "${condition.operator}" for ${column.name}. Use one of the listed operators.`)
    return xml
  }
  const kind = operatorKind(operator)
  let value = ''
  if (kind !== 'none') {
    const raw = listValues(condition, kind === 'list')
    if (!raw.length) {
      errors.push(`Operator ${operator} on ${column.name} needs a value.`)
      return xml
    }
    if (kind === 'number') {
      if (!/^\d+$/.test(raw[0])) {
        errors.push(`Operator ${operator} on ${column.name} needs a whole number, not "${raw[0]}".`)
        return xml
      }
      value = raw[0]
    } else {
      const converted: string[] = []
      for (const item of kind === 'list' ? raw : [raw.join(', ')]) {
        const result = convertValue(column, operator, item)
        if ('error' in result) {
          errors.push(result.error)
          return xml
        }
        converted.push(result.value)
      }
      value = converted.join(',')
      // "like" without wildcards is an exact match, which is never what "contains" meant.
      if ((operator === 'like' || operator === 'not-like') && !value.includes('%')) value = `%${value}%`
    }
  }
  try {
    return addCondition(xml, target.key, column.name, operator, value, groupPath)
  } catch (err) {
    errors.push(`Condition on ${column.name}: ${err instanceof Error ? err.message : 'could not be added'}.`)
    return xml
  }
}

function addFilterTo(
  xml: string,
  target: Target,
  filter: SpecFilter,
  errors: string[],
  parentPath?: number[],
  depth = 1
): string {
  if (depth > MAX_FILTER_DEPTH) {
    errors.push(`Filters are nested too deeply; use at most ${MAX_FILTER_DEPTH} levels.`)
    return xml
  }
  if (!filter.conditions.length && !filter.filters.length) return xml
  const group = addFilterGroup(xml, target.key, filter.type, parentPath)
  let next = group.xml
  for (const condition of filter.conditions) next = addConditionTo(next, target, condition, group.path, errors)
  for (const child of filter.filters) next = addFilterTo(next, target, child, errors, group.path, depth + 1)
  return next
}

function validColumns(names: string[], schema: TableSchema, where: string, errors: string[]): string[] {
  const valid: string[] = []
  for (const raw of names) {
    const column = schema.columns.find((item) => item.name.toLowerCase() === raw.trim().toLowerCase())
    if (!column) errors.push(`Unknown column "${raw}"${where}. Use only columns from the list.`)
    else if (!valid.includes(column.name)) valid.push(column.name)
  }
  return valid
}

/** Adds sorting and top, and drops filter groups left empty because every condition in them was invalid. */
function finish(xml: string, orders: { attribute: string; descending: boolean }[], top: number | undefined): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const entity = Array.from(root.children).find((child) => child.tagName === 'entity')!
  let removed = true
  while (removed) {
    removed = false
    for (const filter of Array.from(root.getElementsByTagName('filter'))) {
      if (!filter.children.length) {
        filter.remove()
        removed = true
      }
    }
  }
  for (const order of orders) {
    const element = doc.createElement('order')
    element.setAttribute('attribute', order.attribute)
    if (order.descending) element.setAttribute('descending', 'true')
    entity.appendChild(element)
  }
  if (top !== undefined) root.setAttribute('top', String(top))
  return serialize(doc, xml)
}

/**
 * Builds FetchXML for `base` from the model's spec, checking every name, operator and value against
 * metadata. Invalid parts are left out and reported, so the result is always a runnable query.
 * `related` holds the schemas of tables the spec joins to, keyed by lowercased lookup column.
 */
export function specToFetchXml(spec: QuerySpec, base: TableSchema, related: Record<string, TableSchema>): BuildResult {
  const errors: string[] = []
  const baseTarget: Target = { key: '', schema: base }
  let xml = starterFetch(base.table, base.primaryId)

  const columns = validColumns(spec.columns, base, ` on ${base.table}`, errors).filter((name) => name !== base.primaryId)
  if (!columns.length && base.primaryName && base.primaryName !== base.primaryId) columns.push(base.primaryName)
  if (columns.length) xml = addColumns(xml, '', columns)

  if (spec.filter) xml = addFilterTo(xml, baseTarget, spec.filter, errors)

  const taken: string[] = []
  for (const link of spec.links) {
    const lookupName = link.lookup.trim().toLowerCase()
    const lookups = base.lookups.filter((item) => item.attribute.toLowerCase() === lookupName)
    if (!lookups.length) {
      errors.push(`"${link.lookup}" is not a lookup on ${base.table}. Use a lookup column from the list.`)
      continue
    }
    const schema = related[lookupName]
    const lookup = (schema && lookups.find((item) => item.table === schema.table)) ?? lookups[0]
    if (!schema) {
      errors.push(`Columns of ${lookup.table} were not loaded; the join on ${lookup.attribute} was skipped.`)
      continue
    }
    const alias = uniqueAlias(link.alias && /^[a-z_][a-z0-9_]*$/i.test(link.alias) ? link.alias : lookup.table, taken)
    taken.push(alias)
    const hasFilter = !!link.filter && (link.filter.conditions.length > 0 || link.filter.filters.length > 0)
    const linkType =
      link.type?.toLowerCase() === 'inner' || (hasFilter && link.type?.toLowerCase() !== 'outer') ? 'inner' : 'outer'
    try {
      xml = addRelationship(xml, lookup.relationship, { direction: 'many-to-one', alias, linkType })
    } catch (err) {
      errors.push(`Join on ${lookup.attribute}: ${err instanceof Error ? err.message : 'could not be added'}.`)
      continue
    }
    const target: Target = { key: alias, schema }
    const linkColumns = validColumns(link.columns, schema, ` on ${schema.table}`, errors)
    if (linkColumns.length) xml = addColumns(xml, alias, linkColumns)
    if (link.filter) xml = addFilterTo(xml, target, link.filter, errors)
  }

  const orders: { attribute: string; descending: boolean }[] = []
  for (const order of spec.orders) {
    const column = base.columns.find((item) => item.name.toLowerCase() === order.attribute?.trim().toLowerCase())
    if (!column) errors.push(`Cannot sort by unknown column "${order.attribute}" on ${base.table}.`)
    else orders.push({ attribute: column.name, descending: order.descending })
  }

  let top: number | undefined
  if (spec.top !== undefined && spec.top !== null && spec.top !== '') {
    const value = Number(spec.top)
    if (Number.isInteger(value) && value >= 1 && value <= 5000) top = value
    else errors.push(`top must be a whole number from 1 to 5000, not "${spec.top}".`)
  }

  xml = finish(xml, orders, top)
  return { xml: formatFetchXml(xml), errors }
}
