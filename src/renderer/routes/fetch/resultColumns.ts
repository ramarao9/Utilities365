const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Expected = { key: string; candidates: string[] }

/** The result keys a query's <attribute> elements produce, in XML order. Read leniently; odd XML gives []. */
function expectedColumns(xml: string): Expected[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) return []
  const entity = Array.from(doc.documentElement.children).find((child) => child.tagName === 'entity')
  if (!entity) return []
  const expected: Expected[] = []
  const visit = (table: Element, alias: string | null) => {
    for (const child of Array.from(table.children)) {
      if (child.tagName === 'link-entity') {
        visit(child, child.getAttribute('alias'))
        continue
      }
      if (child.tagName !== 'attribute') continue
      const name = child.getAttribute('name')
      const columnAlias = child.getAttribute('alias')
      if (columnAlias) expected.push({ key: columnAlias, candidates: [columnAlias] })
      else if (name && alias)
        expected.push({ key: `${alias}.${name}`, candidates: [`${alias}.${name}`, `${alias}_x002e_${name}`] })
      else if (name && !alias) expected.push({ key: name, candidates: [name, `_${name}_value`] })
    }
  }
  visit(entity, null)
  return expected
}

/**
 * Table columns for a result page: every column the query asks for, in XML order, even when no row
 * has a value (Dataverse leaves empty values out of rows), followed by any other keys the rows carry.
 */
export function resultColumns(xml: string, rows: Record<string, unknown>[]): string[] {
  const present = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  const have = new Set(present)
  const columns: string[] = []
  const used = new Set<string>()
  for (const { key, candidates } of expectedColumns(xml)) {
    const found = candidates.find((candidate) => have.has(candidate)) ?? key
    if (used.has(found)) continue
    used.add(found)
    columns.push(found)
  }
  return [...columns, ...present.filter((key) => !used.has(key))]
}

/** Columns whose values are all record IDs (GUIDs), such as the primary ID and lookup IDs. Empty columns don't count. */
export function idOnlyColumns(columns: string[], rows: Record<string, unknown>[]): Set<string> {
  return new Set(
    columns.filter((key) => {
      const values = rows.map((row) => row[key]).filter((value) => value != null && value !== '')
      return values.length > 0 && values.every((value) => typeof value === 'string' && GUID.test(value))
    })
  )
}
