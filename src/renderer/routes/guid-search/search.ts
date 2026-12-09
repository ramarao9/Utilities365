import type { RetrieveMultipleRequest } from 'dynamics-web-api'

export interface SearchableEntity {
  displayName: string
  logicalName: string
  entitySetName: string
  primaryIdAttribute: string
  primaryNameAttribute: string
}

export interface GuidMatch {
  entity: SearchableEntity
  id: string
  name: string
}

/* eslint-disable @typescript-eslint/no-explicit-any -- raw Dataverse metadata */
/** Tables worth searching: user data with a primary name, excluding virtual/elastic and intersect-like tables. */
export function toSearchableEntities(metadata: any[]): SearchableEntity[] {
  return metadata
    .filter(
      (m) =>
        m.PrimaryNameAttribute &&
        m.PrimaryIdAttribute &&
        m.EntitySetName &&
        m.OwnershipType !== 'None' &&
        m.IsCustomizable?.Value &&
        m.ExternalName == null &&
        !String(m.PrimaryNameAttribute).endsWith('idname')
    )
    .map((m) => ({
      displayName: m.DisplayName?.UserLocalizedLabel?.Label ?? m.DisplayName?.LocalizedLabels?.[0]?.Label ?? m.LogicalName,
      logicalName: m.LogicalName,
      entitySetName: m.EntitySetName,
      primaryIdAttribute: m.PrimaryIdAttribute,
      primaryNameAttribute: m.PrimaryNameAttribute
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const GUID = /^\{?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}?$/i

/** Returns the bare lower-case GUID, or null when the text is not a GUID. Guards the OData filter. */
export function normalizeGuid(text: string): string | null {
  const match = GUID.exec(text.trim())
  return match ? match[1].toLowerCase() : null
}

export type BatchRunner = (requests: RetrieveMultipleRequest[]) => Promise<unknown[]>
export type SingleRunner = (request: RetrieveMultipleRequest) => Promise<unknown>

interface SearchOptions {
  batchSize?: number
  concurrency?: number
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/**
 * Looks for `guid` as the primary key of each table, using $batch requests.
 * Batches run a few at a time and the search stops at the first match.
 * If a whole batch fails (e.g. no read privilege on one table), its tables are retried one by one.
 */
export async function searchGuid(
  guid: string,
  entities: SearchableEntity[],
  runBatch: BatchRunner,
  runSingle: SingleRunner,
  { batchSize = 50, concurrency = 3, signal, onProgress }: SearchOptions = {}
): Promise<GuidMatch | null> {
  const chunks: SearchableEntity[][] = []
  for (let i = 0; i < entities.length; i += batchSize) chunks.push(entities.slice(i, i + batchSize))

  const toRequest = (e: SearchableEntity): RetrieveMultipleRequest => ({
    collection: e.entitySetName,
    select: [e.primaryIdAttribute, e.primaryNameAttribute],
    filter: `${e.primaryIdAttribute} eq ${guid}`,
    top: 1
  })

  const matchIn = (chunk: SearchableEntity[], responses: unknown[]): GuidMatch | null => {
    for (let i = 0; i < chunk.length; i++) {
      const rows = (responses[i] as { value?: Record<string, unknown>[] } | undefined)?.value
      if (rows && rows.length > 0) {
        const entity = chunk[i]
        return {
          entity,
          id: String(rows[0][entity.primaryIdAttribute]),
          name: String(rows[0][entity.primaryNameAttribute] ?? '')
        }
      }
    }
    return null
  }

  let found: GuidMatch | null = null
  let next = 0
  let done = 0

  const worker = async () => {
    while (!found && !signal?.aborted && next < chunks.length) {
      const chunk = chunks[next++]
      let responses: unknown[]
      try {
        responses = await runBatch(chunk.map(toRequest))
      } catch {
        const settled = await Promise.allSettled(chunk.map((e) => runSingle(toRequest(e))))
        responses = settled.map((r) => (r.status === 'fulfilled' ? r.value : undefined))
      }
      found ??= matchIn(chunk, responses)
      done += chunk.length
      onProgress?.(done, entities.length)
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, chunks.length) }, worker))
  return found
}
