import { executeFetchXml, retrieveEntity } from '@/lib/dataverse'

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

export async function fetchPreview(xml: string, signal?: AbortSignal) {
  const name = fetchEntityName(xml)
  const metadata = await retrieveEntity(`LogicalName='${name}'`, ['LogicalName', 'EntitySetName', 'PrimaryIdAttribute'])
  const entity = metadata as { EntitySetName?: string; PrimaryIdAttribute?: string }
  if (!entity.EntitySetName || !entity.PrimaryIdAttribute) {
    throw new Error(`Metadata for ${name} is unavailable or missing its entity set and primary ID.`)
  }
  if (signal?.aborted) throw new DOMException('Fetch cancelled.', 'AbortError')
  const response = await executeFetchXml(entity.EntitySetName, xml, signal)
  const rows = response.value.map((row: Record<string, unknown>) => {
    const result = { ...row }
    delete result['@odata.etag']
    return result
  })
  return {
    uniqueidattribute: entity.PrimaryIdAttribute,
    data: rows
  }
}
