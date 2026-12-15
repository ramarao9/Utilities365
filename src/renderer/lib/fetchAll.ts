import { executeFetchPage, retrieveEntity } from '@/lib/dataverse'
import { fetchEntityName } from '@/lib/fetchPreview'

type Row = Record<string, unknown>
type Metadata = { EntitySetName?: string; PrimaryIdAttribute?: string }
type Options = { signal?: AbortSignal; onProgress?: (rows: number) => void }

const pageSize = 500
const moreKey = '@Microsoft.Dynamics.CRM.morerecords'
const cookieKey = '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie'

function checkCancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Fetch cancelled.', 'AbortError')
}

function documentFor(xml: string): Document {
  fetchEntityName(xml)
  return new DOMParser().parseFromString(xml, 'application/xml')
}

async function metadataFor(name: string): Promise<Required<Metadata>> {
  if (!/^[a-z][a-z0-9_]*$/i.test(name)) throw new Error('Invalid entity name in FetchXML.')
  const metadata = (await retrieveEntity(`LogicalName='${name}'`, ['EntitySetName', 'PrimaryIdAttribute'])) as Metadata
  if (!metadata.EntitySetName || !metadata.PrimaryIdAttribute) throw new Error(`Metadata is unavailable for ${name}.`)
  return { EntitySetName: metadata.EntitySetName, PrimaryIdAttribute: metadata.PrimaryIdAttribute }
}

function decodeCookie(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Dataverse returned an invalid paging cookie.')
  const doc = new DOMParser().parseFromString(value, 'application/xml')
  const encoded = doc.documentElement.getAttribute('pagingcookie')
  if (doc.querySelector('parsererror') || !encoded) throw new Error('Dataverse returned an invalid paging cookie.')
  try {
    return decodeURIComponent(decodeURIComponent(encoded))
  } catch {
    throw new Error('Dataverse returned an invalid encoded paging cookie.')
  }
}

function unsupportedQuery(root: Element) {
  const enabled = (name: string) => {
    const value = root.getAttribute(name)?.toLowerCase()
    return value !== undefined && !['false', '0'].includes(value)
  }
  if (enabled('distinct') || enabled('aggregate') || root.querySelector('[aggregate], [groupby], order[alias]')) {
    throw new Error('Full export and optimized count do not support distinct, aggregate, grouped, or alias-ordered queries.')
  }
  if (['page', 'count', 'paging-cookie', 'returntotalrecordcount'].some((name) => root.hasAttribute(name))) {
    throw new Error('Remove existing paging and returntotalrecordcount attributes before a full export or count.')
  }
}

async function prepare(xml: string, countOnly: boolean, signal?: AbortSignal) {
  const doc = documentFor(xml)
  const root = doc.documentElement
  unsupportedQuery(root)
  const entity = Array.from(root.children).find((element) => element.tagName === 'entity')!
  const base = await metadataFor(entity.getAttribute('name')!)
  checkCancelled(signal)
  const top = root.getAttribute('top')
  if (top !== null && (!/^[1-9]\d*$/.test(top) || Number(top) > 5000)) {
    throw new Error('FetchXML top must be between 1 and 5,000 for a complete count or export.')
  }
  const links = Array.from(entity.querySelectorAll('link-entity'))
  if (links.some((link) => Array.from(link.children).some((child) => child.tagName === 'order'))) {
    throw new Error('Move linked-entity orders to the base entity using entityname before a full export or count.')
  }
  const aliases = new Set<string>()
  const baseAlias = entity.getAttribute('alias')
  if (baseAlias) aliases.add(baseAlias.toLowerCase())
  for (const link of links) {
    const type = link.getAttribute('link-type') || 'inner'
    const alias = link.getAttribute('alias')
    if (!['inner', 'outer'].includes(type) || !alias || !/^[a-z][a-z0-9_]*$/i.test(alias) || aliases.has(alias.toLowerCase())) {
      throw new Error('Full export and count require unique aliases and inner or outer link-entities.')
    }
    aliases.add(alias.toLowerCase())
  }
  if (countOnly) {
    for (const parent of [entity, ...links]) {
      for (const child of Array.from(parent.children)) {
        if (child.tagName === 'attribute' || child.tagName === 'all-attributes') child.remove()
      }
    }
    const attribute = doc.createElement('attribute')
    attribute.setAttribute('name', base.PrimaryIdAttribute)
    entity.insertBefore(attribute, entity.firstChild)
  }
  if (top === null) {
    // Unique keys break ties without removing any user-specified sort criteria.
    const orders = Array.from(entity.children).filter((element) => element.tagName === 'order')
    const insertionPoint = orders.length
      ? orders[orders.length - 1].nextSibling
      : (Array.from(entity.children).find((element) => element.tagName === 'link-entity') ?? null)
    const baseOrder = doc.createElement('order')
    baseOrder.setAttribute('attribute', base.PrimaryIdAttribute)
    entity.insertBefore(baseOrder, insertionPoint)
    for (const link of links) {
      const linkMetadata = await metadataFor(link.getAttribute('name') || '')
      checkCancelled(signal)
      const order = doc.createElement('order')
      order.setAttribute('entityname', link.getAttribute('alias')!)
      order.setAttribute('attribute', linkMetadata.PrimaryIdAttribute)
      entity.insertBefore(order, insertionPoint)
    }
    root.setAttribute('count', String(pageSize))
  }
  return { doc, root, collection: base.EntitySetName, top: top !== null }
}

export async function visitFetchRows(xml: string, countOnly: boolean, visit: (rows: Row[]) => void, options: Options = {}) {
  checkCancelled(options.signal)
  const { doc, root, collection, top } = await prepare(xml, countOnly, options.signal)
  let page = 1
  let total = 0
  let usedCookie = false
  while (true) {
    checkCancelled(options.signal)
    if (!top) root.setAttribute('page', String(page))
    const response = await executeFetchPage(collection, new XMLSerializer().serializeToString(doc), options.signal)
    checkCancelled(options.signal)
    if (!Array.isArray(response.value)) throw new Error('Dataverse returned an invalid FetchXML response.')
    if (!top && response.value.length > pageSize) throw new Error('Dataverse returned more rows than the requested page size.')
    visit(response.value)
    total += response.value.length
    options.onProgress?.(total)
    checkCancelled(options.signal)
    const result = response as typeof response & Record<string, unknown>
    const more = result[moreKey]
    if (more !== undefined && typeof more !== 'boolean') throw new Error('Dataverse returned invalid paging metadata.')
    if (
      !top &&
      !usedCookie &&
      result[cookieKey] === undefined &&
      page * pageSize >= 50000 &&
      response.value.length === pageSize
    ) {
      throw new Error('Simple paging reached its 50,000-row limit; count/export may be incomplete.')
    }
    if (more !== true) {
      if (!top && !usedCookie && result[cookieKey] !== undefined) {
        throw new Error('Dataverse returned a paging cookie without a more-records indication; count/export is incomplete.')
      }
      if (!top && !usedCookie && response.value.length === pageSize && more === undefined) {
        page++
        continue
      }
      return total
    }
    if (top) throw new Error('Dataverse returned more rows than fit in the requested top query; count/export is incomplete.')
    if (response.value.length === 0)
      throw new Error('Dataverse returned an empty page with more records; count/export is incomplete.')
    const cookie = result[cookieKey]
    if (cookie !== undefined) {
      root.setAttribute('paging-cookie', decodeCookie(cookie))
      usedCookie = true
    } else {
      if (usedCookie) throw new Error('Dataverse stopped returning paging cookies; count/export is incomplete.')
      if (page * pageSize >= 50000) throw new Error('Simple paging reached its 50,000-row limit; count/export is incomplete.')
    }
    page++
  }
}

export const countFetchRows = (xml: string, options?: Options) => visitFetchRows(xml, true, () => {}, options)

export async function exportFetchRows(xml: string, options?: Options): Promise<Row[]> {
  const rows: Row[] = []
  await visitFetchRows(xml, false, (page) => rows.push(...page), options)
  return rows
}

function csvCell(value: unknown): string {
  let text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  let first = 0
  while (first < text.length && (text.charCodeAt(first) <= 32 || /\s/u.test(text[first]))) first++
  if ('=+-@'.includes(text[first] ?? '\0')) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function rowsToCsv(rows: Row[]): string {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  return [columns.map(csvCell).join(','), ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(','))].join(
    '\r\n'
  )
}

export function downloadFetchRows(rows: Row[], format: 'json' | 'csv') {
  const content = format === 'json' ? JSON.stringify(rows, null, 2) : '\ufeff' + rowsToCsv(rows)
  const url = URL.createObjectURL(
    new Blob([content], { type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8' })
  )
  const link = document.createElement('a')
  link.href = url
  link.download = `fetch-results.${format}`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
