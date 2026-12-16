import { fetchEntityName } from '@/lib/fetchPreview'
import { formatFetchXml } from './formatFetchXml'
import { logicalName, serialize } from './guidedFetch'

export type FetchNode = {
  /** Element-child indexes from <fetch>; [] is the root, [0] usually the base entity. */
  path: number[]
  tag: string
  attributes: Record<string, string>
  children: FetchNode[]
}

export type EditableField = { name: string; kind: 'logical' | 'text' | 'choice'; choices?: string[] }

export const conditionOperators: { value: string; label: string }[] = [
  { value: 'eq', label: 'equals' },
  { value: 'ne', label: 'not equal' },
  { value: 'like', label: 'like' },
  { value: 'not-like', label: 'not like' },
  { value: 'gt', label: 'greater than' },
  { value: 'ge', label: 'greater or equal' },
  { value: 'lt', label: 'less than' },
  { value: 'le', label: 'less or equal' },
  { value: 'null', label: 'is null' },
  { value: 'not-null', label: 'is not null' }
]

/** Attributes the tree editor may change, per element. Anything else must be edited in the XML. */
export const editableFields: Record<string, EditableField[]> = {
  fetch: [
    { name: 'top', kind: 'text' },
    { name: 'distinct', kind: 'choice', choices: ['', 'true', 'false'] }
  ],
  attribute: [
    { name: 'name', kind: 'logical' },
    { name: 'alias', kind: 'logical' }
  ],
  order: [
    { name: 'attribute', kind: 'logical' },
    { name: 'descending', kind: 'choice', choices: ['', 'true', 'false'] }
  ],
  filter: [{ name: 'type', kind: 'choice', choices: ['and', 'or'] }],
  condition: [
    { name: 'attribute', kind: 'logical' },
    { name: 'operator', kind: 'choice', choices: conditionOperators.map((item) => item.value) },
    { name: 'value', kind: 'text' }
  ],
  'link-entity': [
    { name: 'alias', kind: 'logical' },
    { name: 'link-type', kind: 'choice', choices: ['inner', 'outer'] },
    { name: 'from', kind: 'logical' },
    { name: 'to', kind: 'logical' }
  ]
}

function load(xml: string) {
  fetchEntityName(xml)
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  return { doc, root: doc.documentElement }
}

function toNode(element: Element, path: number[]): FetchNode {
  const attributes: Record<string, string> = {}
  for (const attribute of Array.from(element.attributes)) attributes[attribute.name] = attribute.value
  return {
    path,
    tag: element.tagName,
    attributes,
    children: Array.from(element.children).map((child, index) => toNode(child, [...path, index]))
  }
}

export function parseFetchTree(xml: string): FetchNode {
  return toNode(load(xml).root, [])
}

function elementAt(root: Element, path: number[]): Element {
  let current = root
  for (const index of path) {
    const next = current.children[index]
    if (!next) throw new Error('That part of the query no longer exists.')
    current = next
  }
  return current
}

export function nodeAt(tree: FetchNode, path: number[]): FetchNode | undefined {
  let current: FetchNode | undefined = tree
  for (const index of path) current = current?.children[index]
  return current
}

export const samePath = (a: number[], b: number[]) => a.length === b.length && a.every((value, index) => value === b[index])

export function isRemovable(node: FetchNode) {
  return node.path.length > 0 && !(node.path.length === 1 && node.tag === 'entity')
}

export function removeNode(xml: string, path: number[]): string {
  const { doc, root } = load(xml)
  const element = elementAt(root, path)
  if (element === root || (element.parentElement === root && element.tagName === 'entity')) {
    throw new Error('The fetch root and base table cannot be removed.')
  }
  let parent: Element | null = element.parentElement
  element.remove()
  // A filter with nothing left in it is meaningless; prune it (and any emptied parent filters).
  while (parent && parent.tagName === 'filter' && parent.children.length === 0) {
    const next: Element | null = parent.parentElement
    parent.remove()
    parent = next
  }
  return formatFetchXml(serialize(doc, xml))
}

export function updateNodeAttributes(xml: string, path: number[], changes: Record<string, string>): string {
  const { doc, root } = load(xml)
  const element = elementAt(root, path)
  const fields = editableFields[element.tagName] ?? []
  for (const [name, raw] of Object.entries(changes)) {
    const field = fields.find((item) => item.name === name)
    if (!field) throw new Error(`The ${name} attribute of <${element.tagName}> cannot be edited here.`)
    const value = raw.trim()
    if (!value) {
      if (element.tagName === 'condition' && name === 'operator') throw new Error('A condition needs an operator.')
      if (['attribute', 'order', 'condition'].includes(element.tagName) && ['name', 'attribute'].includes(name)) {
        throw new Error(`<${element.tagName}> needs a column name.`)
      }
      element.removeAttribute(name)
      continue
    }
    if (field.kind === 'logical') logicalName(value)
    if (field.kind === 'choice' && !field.choices?.includes(value)) throw new Error(`Choose a valid ${name}.`)
    if (element.tagName === 'fetch' && name === 'top' && !/^[1-9]\d*$/.test(value)) {
      throw new Error('Top must be a positive whole number.')
    }
    element.setAttribute(name, field.kind === 'text' ? raw : value)
  }
  if (element.tagName === 'condition' && ['null', 'not-null'].includes(element.getAttribute('operator') ?? '')) {
    element.removeAttribute('value')
  }
  return formatFetchXml(serialize(doc, xml))
}

/** The builder "Apply to" key for an entity node: '' for the base table, the alias for a link-entity. */
export function targetKeyFor(node: FetchNode): string | undefined {
  if (node.tag === 'entity' && node.path.length === 1) return ''
  if (node.tag === 'link-entity') return node.attributes.alias || undefined
  return undefined
}
