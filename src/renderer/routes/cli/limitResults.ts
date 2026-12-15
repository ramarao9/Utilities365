const MAX_ROWS = 100

/** Cap the total number of array entries reachable from a CLI result. */
export function limitCliResult(value: unknown): { value: unknown; truncated: boolean } {
  let remaining = MAX_ROWS
  let truncated = false
  const visit = (item: unknown): unknown => {
    if (Array.isArray(item)) {
      const result: unknown[] = []
      for (const entry of item) {
        if (remaining === 0) {
          truncated = true
          break
        }
        remaining--
        result.push(visit(entry))
      }
      return result
    }
    if (item && typeof item === 'object') {
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, visit(child)]))
    }
    return item
  }
  return { value: visit(value), truncated }
}
