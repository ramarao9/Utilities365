import { fetchEntityName } from '@/lib/fetchPreview'

export type Relationship = {
  SchemaName: string
  ReferencedEntity: string
  ReferencedAttribute: string
  ReferencingEntity: string
  ReferencingAttribute: string
}

function parse(xml: string) {
  fetchEntityName(xml)
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const enabled = (name: string) => {
    const value = root.getAttribute(name)?.toLowerCase()
    return value !== undefined && !['false', '0'].includes(value)
  }
  if (root.hasAttribute('xmlns') || enabled('aggregate') || enabled('distinct')) {
    throw new Error('Guided edits do not support namespaced, aggregate, or distinct queries; edit the XML directly.')
  }
  const entity = Array.from(root.children).find((child) => child.tagName === 'entity')!
  return { doc, entity }
}

export function fetchTargets(xml: string): { key: string; name: string }[] {
  const { entity } = parse(xml)
  const targets = [{ key: '', name: entity.getAttribute('name')! }]
  const aliases = new Set<string>()
  for (const link of Array.from(entity.querySelectorAll('link-entity'))) {
    const alias = link.getAttribute('alias')
    const name = link.getAttribute('name')
    if (!alias || !name || aliases.has(alias.toLowerCase())) {
      throw new Error('Give every link-entity a unique alias before using guided edits.')
    }
    aliases.add(alias.toLowerCase())
    targets.push({ key: alias, name: logicalName(name) })
  }
  return targets
}

function getTarget(entity: Element, key: string) {
  if (!key) return entity
  const targets = Array.from(entity.querySelectorAll('link-entity')).filter((link) => link.getAttribute('alias') === key)
  if (targets.length !== 1) throw new Error('The selected link-entity is no longer available.')
  return targets[0]
}

export function logicalName(value: string) {
  if (!/^[a-z][a-z0-9_]*$/i.test(value)) throw new Error('Select a valid logical name from metadata.')
  return value
}

export function serialize(doc: Document, original: string): string {
  const declaration = original.match(/^\s*(<\?xml\s[\s\S]*?\?>)/)?.[1]
  return (declaration ? `${declaration}\n` : '') + new XMLSerializer().serializeToString(doc)
}

export function addColumn(xml: string, targetKey: string, name: string) {
  const { doc, entity } = parse(xml)
  const target = getTarget(entity, targetKey)
  if (target === entity && !Array.from(target.children).some((child) => child.tagName === 'attribute')) {
    throw new Error('The base query already selects all columns. Edit the XML directly to replace that projection.')
  }
  if (
    Array.from(target.children).some(
      (child) => child.tagName === 'all-attributes' || (child.tagName === 'attribute' && child.getAttribute('name') === name)
    )
  ) {
    throw new Error('This column is already selected, or all columns are selected.')
  }
  const attr = doc.createElement('attribute')
  attr.setAttribute('name', logicalName(name))
  target.insertBefore(attr, target.firstChild)
  return serialize(doc, xml)
}

export function addCondition(xml: string, targetKey: string, name: string, operator: string, value: string) {
  const { doc, entity } = parse(xml)
  if (!['eq', 'ne', 'like', 'null', 'not-null'].includes(operator)) throw new Error('Select a supported filter operator.')
  const target = getTarget(entity, targetKey)
  const filter = doc.createElement('filter')
  filter.setAttribute('type', 'and')
  const condition = doc.createElement('condition')
  condition.setAttribute('attribute', logicalName(name))
  condition.setAttribute('operator', operator)
  if (!['null', 'not-null'].includes(operator)) condition.setAttribute('value', value)
  filter.appendChild(condition)
  target.appendChild(filter)
  return serialize(doc, xml)
}

export function addRelationship(xml: string, relationship: Relationship) {
  const { doc, entity } = parse(xml)
  const base = entity.getAttribute('name')
  const referencing = relationship.ReferencingEntity === base
  if (!referencing && relationship.ReferencedEntity !== base) throw new Error('Relationship does not belong to the base table.')
  const name = logicalName(referencing ? relationship.ReferencedEntity : relationship.ReferencingEntity)
  const from = logicalName(referencing ? relationship.ReferencedAttribute : relationship.ReferencingAttribute)
  const to = logicalName(referencing ? relationship.ReferencingAttribute : relationship.ReferencedAttribute)
  const existing = new Set(
    Array.from(entity.querySelectorAll('link-entity')).map((link) => link.getAttribute('alias')?.toLowerCase())
  )
  let index = 1
  while (existing.has(`related${index}`)) index++
  const link = doc.createElement('link-entity')
  link.setAttribute('name', name)
  link.setAttribute('from', from)
  link.setAttribute('to', to)
  link.setAttribute('alias', `related${index}`)
  link.setAttribute('link-type', 'inner')
  entity.appendChild(link)
  return serialize(doc, xml)
}

/** A minimal query for a table, selecting its primary ID and (when present) primary name column. */
export function starterFetch(table: string, primaryId?: string | null, primaryName?: string | null) {
  const columns = [...new Set([primaryId, primaryName].filter((value): value is string => !!value))]
  const attributes = columns.map((name) => `    <attribute name="${logicalName(name)}" />\n`).join('')
  return `<fetch>\n  <entity name="${logicalName(table)}">\n${attributes}  </entity>\n</fetch>`
}
