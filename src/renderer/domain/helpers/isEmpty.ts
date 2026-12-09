/** Drop-in replacement for the `is-empty` package used by v1. */
export default function isEmpty(value: unknown): boolean {
  if (value == null) return true
  if (typeof value === 'boolean') return false
  if (typeof value === 'number') return value === 0
  if (typeof value === 'string' || Array.isArray(value)) return value.length === 0
  if (typeof value === 'function') return value.length === 0
  if (value instanceof Error) return value.message === ''
  if (value instanceof Map || value instanceof Set) return value.size === 0
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}
