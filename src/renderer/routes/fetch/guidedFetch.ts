import { fetchEntityName } from '@/lib/fetchPreview'
import { conditionOperators, operatorKind } from './operators'

export type Relationship = {
  SchemaName: string
  ReferencedEntity: string
  ReferencedAttribute: string
  ReferencingEntity: string
  ReferencingAttribute: string
}

/** Which side of a relationship the joining table is on: it holds the lookup (N:1) or is looked up (1:N). */
export type RelationshipDirection = 'many-to-one' | 'one-to-many'
export type LinkType = 'inner' | 'outer'

export type FilterGroup = {
  /** Element-child path from <fetch>, as used by the query tree. */
  path: number[]
  key: string
  type: 'and' | 'or'
  depth: number
  conditions: number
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

/** How many joins deep the builder goes below the base table (base → level 1 → level 2). */
export const MAX_LINK_DEPTH = 2

export type FetchTarget = {
  /** '' for the base table, otherwise the link-entity alias. */
  key: string
  name: string
  /** Key of the table this one is joined from; null for the base table. */
  parentKey: string | null
  /** 0 for the base table, 1 for a direct join, 2 for a join of a join, … */
  depth: number
  /** The link-entity's link-type attribute; undefined for the base table. */
  linkType?: string
}

/** Walks up from a link-entity to the table it is joined from. */
function linkParent(link: Element) {
  let depth = 1
  let parent = link.parentElement
  while (parent && parent.tagName !== 'link-entity' && parent.tagName !== 'entity') parent = parent.parentElement
  let walker = parent
  while (walker && walker.tagName === 'link-entity') {
    depth++
    walker = walker.parentElement
    while (walker && walker.tagName !== 'link-entity' && walker.tagName !== 'entity') walker = walker.parentElement
  }
  return { parentKey: parent?.tagName === 'link-entity' ? (parent.getAttribute('alias') ?? '') : '', depth }
}

export function fetchTargets(xml: string): FetchTarget[] {
  const { entity } = parse(xml)
  const targets: FetchTarget[] = [{ key: '', name: entity.getAttribute('name')!, parentKey: null, depth: 0 }]
  const aliases = new Set<string>()
  for (const link of Array.from(entity.querySelectorAll('link-entity'))) {
    const alias = link.getAttribute('alias')
    const name = link.getAttribute('name')
    if (!alias || !name || aliases.has(alias.toLowerCase())) {
      throw new Error('Give every link-entity a unique alias before using guided edits.')
    }
    aliases.add(alias.toLowerCase())
    targets.push({
      key: alias,
      name: logicalName(name),
      ...linkParent(link),
      linkType: link.getAttribute('link-type') ?? undefined
    })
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
  return addColumns(xml, targetKey, [name])
}

/** Adds several columns to a target in one edit, keeping their given order. */
export function addColumns(xml: string, targetKey: string, names: string[]) {
  const { doc, entity } = parse(xml)
  const target = getTarget(entity, targetKey)
  if (!names.length) throw new Error('Select one or more columns to add.')
  if (target === entity && !Array.from(target.children).some((child) => child.tagName === 'attribute')) {
    throw new Error('The base query already selects all columns. Edit the XML directly to replace that projection.')
  }
  const existing = columnSelection(target)
  if (existing.all || names.some((name) => existing.names.has(name))) {
    throw new Error('This column is already selected, or all columns are selected.')
  }
  const anchor = target.firstChild
  for (const name of new Set(names)) {
    const attr = doc.createElement('attribute')
    attr.setAttribute('name', logicalName(name))
    target.insertBefore(attr, anchor)
  }
  return serialize(doc, xml)
}

function columnSelection(target: Element) {
  const children = Array.from(target.children)
  return {
    all: children.some((child) => child.tagName === 'all-attributes'),
    names: new Set(children.filter((child) => child.tagName === 'attribute').map((child) => child.getAttribute('name') ?? ''))
  }
}

/**
 * Columns a target already selects. `all` is true when every column is returned:
 * an `<all-attributes/>` element, or a base entity with no `<attribute>` at all.
 */
export function selectedColumns(xml: string, targetKey: string): { all: boolean; names: Set<string> } {
  const { entity } = parse(xml)
  const target = getTarget(entity, targetKey)
  const selection = columnSelection(target)
  return { ...selection, all: selection.all || (target === entity && !selection.names.size) }
}

function pathOf(element: Element): number[] {
  const path: number[] = []
  let current = element
  while (current.parentElement) {
    path.unshift(Array.from(current.parentElement.children).indexOf(current))
    current = current.parentElement
  }
  return path
}

function elementAt(root: Element, path: number[]): Element | undefined {
  let current: Element | undefined = root
  for (const index of path) current = current?.children[index]
  return current
}

export const pathKey = (path: number[]) => path.join('.')

/** The entity or link-entity that owns a filter. */
function ownerOf(element: Element) {
  let current = element.parentElement
  while (current && current.tagName === 'filter') current = current.parentElement
  return current
}

function filterGroups(target: Element): Element[] {
  const found: Element[] = []
  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (child.tagName !== 'filter') continue
      found.push(child)
      walk(child)
    }
  }
  walk(target)
  return found
}

/** Filter groups (top-level and nested) of a target table, in document order. */
export function listFilterGroups(xml: string, targetKey: string): FilterGroup[] {
  const { entity } = parse(xml)
  const target = getTarget(entity, targetKey)
  return filterGroups(target).map((filter) => {
    let depth = 0
    for (let parent = filter.parentElement; parent && parent !== target; parent = parent.parentElement) depth++
    const path = pathOf(filter)
    return {
      path,
      key: pathKey(path),
      type: filter.getAttribute('type')?.toLowerCase() === 'or' ? 'or' : 'and',
      depth,
      conditions: Array.from(filter.children).filter((child) => child.tagName === 'condition').length
    }
  })
}

/** A filter group of the target: the one at `groupPath`, else the first top-level filter, else a new AND filter. */
function groupFor(doc: Document, target: Element, groupPath?: number[]) {
  if (groupPath) {
    const group = elementAt(doc.documentElement, groupPath)
    if (!group || group.tagName !== 'filter' || ownerOf(group) !== target) {
      throw new Error('The selected filter group is no longer available.')
    }
    return group
  }
  const existing = Array.from(target.children).find((child) => child.tagName === 'filter')
  if (existing) return existing
  const filter = doc.createElement('filter')
  filter.setAttribute('type', 'and')
  target.appendChild(filter)
  return filter
}

export function addCondition(
  xml: string,
  targetKey: string,
  name: string,
  operator: string,
  value: string,
  groupPath?: number[]
) {
  const { doc, entity } = parse(xml)
  if (!conditionOperators.some((item) => item.value === operator)) throw new Error('Select a supported filter operator.')
  const target = getTarget(entity, targetKey)
  const condition = doc.createElement('condition')
  condition.setAttribute('attribute', logicalName(name))
  condition.setAttribute('operator', operator)
  const kind = operatorKind(operator)
  if (kind === 'list') {
    const values = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    if (!values.length) throw new Error('Enter one or more values separated by commas.')
    for (const item of values) {
      const element = doc.createElement('value')
      element.textContent = item
      condition.appendChild(element)
    }
  } else if (kind === 'number') {
    if (!/^\d+$/.test(value.trim())) throw new Error('Enter a whole number for this operator.')
    condition.setAttribute('value', value.trim())
  } else if (kind === 'text') {
    condition.setAttribute('value', value)
  }
  groupFor(doc, target, groupPath).appendChild(condition)
  return serialize(doc, xml)
}

/** Adds an empty AND/OR group inside `parentPath` (or the target table) and returns the new group's path. */
export function addFilterGroup(xml: string, targetKey: string, type: 'and' | 'or', parentPath?: number[]) {
  const { doc, entity } = parse(xml)
  const target = getTarget(entity, targetKey)
  const parent = parentPath ? groupFor(doc, target, parentPath) : target
  const filter = doc.createElement('filter')
  filter.setAttribute('type', type)
  parent.appendChild(filter)
  return { xml: serialize(doc, xml), path: pathOf(filter) }
}

const aliasPattern = /^[a-z_][a-z0-9_]*$/i

/** A free alias based on `base`: `contact`, then `contact_2`, `contact_3`… */
export function uniqueAlias(base: string, taken: Iterable<string>) {
  const used = new Set([...taken].map((alias) => alias.toLowerCase()))
  const stem = base.replace(/[^a-z0-9_]/gi, '_').replace(/^(?=\d)/, '_') || 'link'
  if (!used.has(stem.toLowerCase())) return stem
  let index = 2
  while (used.has(`${stem}_${index}`.toLowerCase())) index++
  return `${stem}_${index}`
}

/** Why an alias can't be used, or '' when it can. */
export function aliasProblem(alias: string, taken: Iterable<string>) {
  if (!alias.trim()) return 'Enter an alias.'
  if (!aliasPattern.test(alias)) return 'Use letters, numbers and underscores, starting with a letter or underscore.'
  if ([...taken].some((item) => item.toLowerCase() === alias.toLowerCase()))
    return 'Another related table already uses this alias.'
  return ''
}

export type RelationshipOptions = {
  /** Apply-to key of the table to join from: '' for the base table, otherwise a link-entity alias. */
  parentKey?: string
  direction?: RelationshipDirection
  alias?: string
  linkType?: LinkType
}

export function addRelationship(xml: string, relationship: Relationship, options: RelationshipOptions = {}) {
  const { doc, entity } = parse(xml)
  const parent = getTarget(entity, options.parentKey ?? '')
  if (parent !== entity && linkParent(parent).depth >= MAX_LINK_DEPTH) {
    throw new Error('The builder joins up to two levels deep; edit the XML to go deeper.')
  }
  const parentName = parent.getAttribute('name')
  const referencing = options.direction ? options.direction === 'many-to-one' : relationship.ReferencingEntity === parentName
  if (
    (referencing && relationship.ReferencingEntity !== parentName) ||
    (!referencing && relationship.ReferencedEntity !== parentName)
  ) {
    throw new Error('Relationship does not belong to the selected table.')
  }
  const name = logicalName(referencing ? relationship.ReferencedEntity : relationship.ReferencingEntity)
  const from = logicalName(referencing ? relationship.ReferencedAttribute : relationship.ReferencingAttribute)
  const to = logicalName(referencing ? relationship.ReferencingAttribute : relationship.ReferencedAttribute)
  const existing = Array.from(entity.querySelectorAll('link-entity'))
    .map((link) => link.getAttribute('alias'))
    .filter((alias): alias is string => !!alias)
  let alias = options.alias?.trim()
  if (alias) {
    const problem = aliasProblem(alias, existing)
    if (problem) throw new Error(problem)
  } else {
    const lower = new Set(existing.map((item) => item.toLowerCase()))
    let index = 1
    while (lower.has(`related${index}`)) index++
    alias = `related${index}`
  }
  const link = doc.createElement('link-entity')
  link.setAttribute('name', name)
  link.setAttribute('from', from)
  link.setAttribute('to', to)
  link.setAttribute('alias', alias)
  link.setAttribute('link-type', options.linkType ?? 'inner')
  parent.appendChild(link)
  return serialize(doc, xml)
}

/**
 * Readies a saved view's FetchXML for guided editing: every link-entity gets a unique alias,
 * since views often leave them out. Other content is left as it is.
 */
export function prepareViewFetch(xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement.tagName !== 'fetch') {
    throw new Error('The view has no valid FetchXML.')
  }
  const links = Array.from(doc.getElementsByTagName('link-entity'))
  const taken = links.map((link) => link.getAttribute('alias')).filter((alias): alias is string => !!alias)
  let changed = false
  for (const link of links) {
    if (link.getAttribute('alias')) continue
    const alias = uniqueAlias(`${link.getAttribute('name') || 'link'}_link`, taken)
    link.setAttribute('alias', alias)
    taken.push(alias)
    changed = true
  }
  return changed ? serialize(doc, xml) : xml
}

/** A minimal query for a table, selecting its primary ID and (when present) primary name column. */
export function starterFetch(table: string, primaryId?: string | null, primaryName?: string | null) {
  const columns = [...new Set([primaryId, primaryName].filter((value): value is string => !!value))]
  const attributes = columns.map((name) => `    <attribute name="${logicalName(name)}" />\n`).join('')
  return `<fetch>\n  <entity name="${logicalName(table)}">\n${attributes}  </entity>\n</fetch>`
}
