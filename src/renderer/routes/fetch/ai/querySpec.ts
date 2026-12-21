import { z } from 'zod'

/**
 * The JSON shape the model is asked to return. Parsing is lenient about the small variations
 * local models produce (synonyms, single values vs arrays); validation against metadata happens
 * when the spec is turned into FetchXML.
 */
const scalar = z.union([z.string(), z.number(), z.boolean()])
const value = z
  .union([scalar, z.array(scalar)])
  .nullable()
  .optional()

const condition = z
  .object({
    attribute: z.string(),
    operator: z.string(),
    value,
    values: z.array(scalar).optional()
  })
  .passthrough()

export type SpecCondition = z.infer<typeof condition>

export type SpecFilter = {
  type: 'and' | 'or'
  conditions: SpecCondition[]
  filters: SpecFilter[]
}

const filterType = z
  .string()
  .optional()
  .transform((type) => (type?.toLowerCase() === 'or' ? 'or' : 'and') as 'and' | 'or')

const filter: z.ZodType<SpecFilter, unknown> = z.lazy(() =>
  z
    .object({
      type: filterType,
      conditions: z.array(condition).optional().default([]),
      filters: z.array(filter).optional().default([])
    })
    .passthrough()
    .transform(({ type, conditions, filters }) => ({ type, conditions, filters }))
)

const columns = z
  .array(z.union([z.string(), z.object({ name: z.string() }).transform((item) => item.name)]))
  .optional()
  .default([])

const link = z
  .object({
    lookup: z.string(),
    alias: z.string().optional(),
    type: z.string().optional(),
    columns,
    filter: filter.optional()
  })
  .passthrough()

export type SpecLink = z.infer<typeof link>

const order = z.object({ attribute: z.string(), descending: z.boolean().optional().default(false) }).passthrough()

export const querySpecSchema = z
  .object({
    columns,
    filter: filter.optional(),
    links: z.array(link).optional().default([]),
    orders: z.array(order).optional().default([]),
    top: z.union([z.number(), z.string()]).nullable().optional()
  })
  .passthrough()

export type QuerySpec = z.infer<typeof querySpecSchema>

/** Common alternative spellings → our keys, applied before validation. */
function normalizeKeys(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const source = { ...(input as Record<string, unknown>) }
  // Small models sometimes nest top-level keys inside "filter"; move them back out.
  if (source.filter && typeof source.filter === 'object' && !Array.isArray(source.filter)) {
    const filter = { ...(source.filter as Record<string, unknown>) }
    for (const key of ['columns', 'links', 'joins', 'orders', 'order', 'orderBy', 'sort', 'top']) {
      if (key in filter) {
        if (source[key] === undefined) source[key] = filter[key]
        delete filter[key]
      }
    }
    source.filter = filter
  }
  const out: Record<string, unknown> = { ...source }
  if (out.filter === undefined && source.filters && !Array.isArray(source.filters)) out.filter = source.filters
  if (out.filter === undefined && Array.isArray(source.conditions)) out.filter = { type: 'and', conditions: source.conditions }
  if (out.orders === undefined && (source.order ?? source.orderBy ?? source.sort)) {
    const raw = source.order ?? source.orderBy ?? source.sort
    out.orders = Array.isArray(raw) ? raw : [raw]
  }
  if (out.links === undefined && Array.isArray(source.joins)) out.links = source.joins
  if (Array.isArray(out.orders)) {
    out.orders = out.orders.map((item) => {
      if (typeof item === 'string') return { attribute: item }
      const o = item as Record<string, unknown>
      const direction = String(o.direction ?? o.dir ?? '').toLowerCase()
      return {
        ...o,
        attribute: o.attribute ?? o.column ?? o.name,
        descending: o.descending ?? (direction.startsWith('desc') ? true : direction ? false : undefined)
      }
    })
  }
  return out
}

export function parseQuerySpec(input: unknown): { spec: QuerySpec } | { error: string } {
  const parsed = querySpecSchema.safeParse(normalizeKeys(input))
  if (parsed.success) return { spec: parsed.data }
  const issue = parsed.error.issues[0]
  return { error: `The JSON does not match the expected shape at "${issue?.path.join('.') || 'root'}": ${issue?.message}.` }
}

const OPERATOR_SYNONYMS: Record<string, string> = {
  '=': 'eq',
  '==': 'eq',
  equals: 'eq',
  equal: 'eq',
  is: 'eq',
  '!=': 'ne',
  '<>': 'ne',
  'not-equal': 'ne',
  'not-equals': 'ne',
  '>': 'gt',
  '>=': 'ge',
  '<': 'lt',
  '<=': 'le',
  contains: 'like',
  'not-contains': 'not-like',
  'does-not-contain': 'not-like',
  'starts-with': 'begins-with',
  startswith: 'begins-with',
  begins: 'begins-with',
  endswith: 'ends-with',
  'is-null': 'null',
  'is-empty': 'null',
  empty: 'null',
  'is-not-null': 'not-null',
  'not-empty': 'not-null',
  'is-not-empty': 'not-null'
}

/** Lower-cases, turns spaces/underscores into dashes and maps common synonyms. */
export function normalizeOperator(raw: string): { operator: string } {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
  return { operator: OPERATOR_SYNONYMS[key] ?? key }
}
