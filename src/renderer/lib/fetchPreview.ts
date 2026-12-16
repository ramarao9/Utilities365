import { executeFetchPage, retrieveEntity } from '@/lib/dataverse'

const moreKey = '@Microsoft.Dynamics.CRM.morerecords'
const cookieKey = '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie'
/** Dataverse returns at most this many rows per FetchXML request when no count is given. */
export const defaultPageSize = 5000

export function fetchEntityName(xml: string): string {
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  if (document.querySelector('parsererror')) throw new Error('FetchXML is not well-formed XML.')
  if (document.doctype) throw new Error('FetchXML must not contain a document type declaration.')
  const root = document.documentElement
  if (root.tagName !== 'fetch') throw new Error('FetchXML must have a <fetch> root.')
  const entities = Array.from(root.children).filter((element) => element.tagName === 'entity')
  if (entities.length !== 1) throw new Error('FetchXML must contain exactly one base <entity>.')
  const name = entities[0].getAttribute('name')?.trim()
  if (!name || !/^[a-z][a-z0-9_]*$/i.test(name)) throw new Error('Enter a valid base entity logical name.')
  return name
}

export function decodeCookie(value: unknown): string {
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

export type PreviewPaging = { page: number; cookie?: string }

export type PreviewResult = {
  uniqueidattribute: string
  /** Base table logical name. */
  logicalName: string
  /** Base table primary name column, when Dataverse reports one. */
  primarynameattribute?: string
  data: Record<string, unknown>[]
  /** 1-based page number this result represents. */
  page: number
  /** Rows per page; row numbers for display are `(page - 1) * pageSize + 1`. */
  pageSize: number
  /** False when the query manages its own paging (top, page, paging-cookie) or is an aggregate. */
  pageable: boolean
  moreRecords: boolean
  /** Decoded paging cookie to request the following page, when Dataverse returned one. */
  nextCookie?: string
}

/** Whether Query Studio may add its own page/count/paging-cookie attributes to this query. */
function pagingFor(root: Element): { pageable: boolean; pageSize: number } {
  const enabled = (name: string) => {
    const value = root.getAttribute(name)?.toLowerCase()
    return value !== undefined && !['false', '0'].includes(value)
  }
  const count = root.getAttribute('count')
  const pageSize = count && /^[1-9]\d*$/.test(count) ? Math.min(Number(count), defaultPageSize) : defaultPageSize
  const pageable = !['top', 'page', 'paging-cookie'].some((name) => root.hasAttribute(name)) && !enabled('aggregate')
  return { pageable, pageSize }
}

/** Runs one page of a FetchXML query. Page 1 is the normal preview; later pages use the paging cookie. */
export async function fetchPreview(
  xml: string,
  signal?: AbortSignal,
  paging: PreviewPaging = { page: 1 }
): Promise<PreviewResult> {
  const name = fetchEntityName(xml)
  const metadata = await retrieveEntity(`LogicalName='${name}'`, [
    'LogicalName',
    'EntitySetName',
    'PrimaryIdAttribute',
    'PrimaryNameAttribute'
  ])
  const entity = metadata as { EntitySetName?: string; PrimaryIdAttribute?: string; PrimaryNameAttribute?: string | null }
  if (!entity.EntitySetName || !entity.PrimaryIdAttribute) {
    throw new Error(`Metadata for ${name} is unavailable or missing its entity set and primary ID.`)
  }
  if (signal?.aborted) throw new DOMException('Fetch cancelled.', 'AbortError')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const { pageable, pageSize } = pagingFor(root)
  if (!pageable && paging.page !== 1) throw new Error('This query manages its own paging; edit the XML to change pages.')
  let request = xml
  if (pageable && paging.page > 1) {
    root.setAttribute('count', String(pageSize))
    root.setAttribute('page', String(paging.page))
    if (paging.cookie) root.setAttribute('paging-cookie', paging.cookie)
    request = new XMLSerializer().serializeToString(doc)
  }
  const response = (await executeFetchPage(entity.EntitySetName, request, signal)) as {
    value: Record<string, unknown>[]
  } & Record<string, unknown>
  if (!Array.isArray(response.value)) throw new Error('Dataverse returned an invalid FetchXML response.')
  const rows = response.value.map((row) => {
    const result = { ...row }
    delete result['@odata.etag']
    return result
  })
  const moreRecords = pageable && response[moreKey] === true
  return {
    uniqueidattribute: entity.PrimaryIdAttribute,
    logicalName: name,
    primarynameattribute: entity.PrimaryNameAttribute ?? undefined,
    data: rows,
    page: paging.page,
    pageSize,
    pageable,
    moreRecords,
    nextCookie: moreRecords && response[cookieKey] !== undefined ? decodeCookie(response[cookieKey]) : undefined
  }
}
