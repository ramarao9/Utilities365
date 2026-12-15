import { DynamicsWebApi, type Expand, type RetrieveMultipleRequest, type RetrieveRequest } from 'dynamics-web-api'
import { getAccessToken, useSession } from '@/store/session'
import { useMetadataCache } from '@/store/metadataCache'
import { useCliSession } from '@/store/cliSession'
import { isWebResource } from '@/lib/platform'

/**
 * Thin wrapper around dynamics-web-api v2. It keeps the function names the
 * domain services were written against, but uses one cached client per
 * connection and fetches tokens from the main process on demand.
 */

let client: { connectionId: string; api: DynamicsWebApi } | null = null

function api(): DynamicsWebApi {
  const { connection } = useSession.getState()
  if (!connection) throw new Error('Not connected to an environment.')
  if (client?.connectionId !== connection.id) {
    client = {
      connectionId: connection.id,
      api: new DynamicsWebApi({
        serverUrl: connection.orgUrl,
        dataApi: { version: '9.2' },
        includeAnnotations: 'OData.Community.Display.V1.FormattedValue',
        ...(isWebResource ? {} : { onTokenRefresh: getAccessToken })
      })
    }
  }
  return client.api
}

/** Forget the client, cached metadata and CLI session (on sign-out / connection switch). */
export function resetDataverse(): void {
  client = null
  useMetadataCache.getState().clear()
  useCliSession.getState().reset()
}

export const getCurrentOrgUrl = (): string => {
  const { connection } = useSession.getState()
  if (!connection) throw new Error('Not connected to an environment.')
  return connection.orgUrl
}

export const create = (data: object, collection: string) => api().create<object, string>({ collection, data })

export const update = (key: string, data: object, collection: string, prefer?: string | string[], select?: string[]) => {
  const preferList = Array.isArray(prefer) ? prefer : prefer ? [prefer] : []
  return api().update<object, object | boolean>({
    key,
    collection,
    data,
    select,
    returnRepresentation: preferList.some((p) => p.includes('return=representation'))
  })
}

export const executeUnboundFunction = (name: string, parameters?: Record<string, unknown>) =>
  api().callFunction({ name, parameters })

export const executeFetchXml = (collection: string, fetchXml: string, signal?: AbortSignal) =>
  api().fetch({ collection, fetchXml, signal })

export const executeFetchPage = (collection: string, fetchXml: string, signal?: AbortSignal) =>
  api().fetch({
    collection,
    fetchXml,
    signal,
    includeAnnotations: 'Microsoft.Dynamics.CRM.fetchxmlpagingcookie,Microsoft.Dynamics.CRM.morerecords'
  })

export const retrieveEntitites = (select?: string[], filter?: string) => api().retrieveEntities({ select, filter })

export const retrieveEntity = (entityKey: string, select?: string[], expand?: Expand[]) =>
  api().retrieveEntity({ key: entityKey, select, expand })

export const retrieveAttribute = (
  entityKey: string,
  attributeKey: string,
  castType?: string,
  select?: string[],
  expand?: Expand[]
) => api().retrieveAttribute({ entityKey, attributeKey, castType, select, expand })

export const retrieveAttributes = (entityKey: string, castType?: string, select?: string[], filter?: string, expand?: Expand[]) =>
  api().retrieveAttributes({ entityKey, castType, select, filter, expand })

export const retrieve = (key: string, collection: string, select?: string[], expand?: Expand[]) =>
  api().retrieve({ key, collection, select, expand })

export const retrieveAll = (collection: string, select?: string[], filter?: string) =>
  api().retrieveAll({ collection, select, filter })

export const retrieveRequest = (request: RetrieveRequest) => api().retrieve(request)

export const retrieveMultiple = (request: RetrieveMultipleRequest) => api().retrieveMultiple(request)

export const batchRetrieveMultipleRequests = async (requests: RetrieveMultipleRequest[]): Promise<unknown[]> => {
  const client = api()
  client.startBatch()
  for (const request of requests) void client.retrieveMultiple(request)
  return client.executeBatch()
}

export const associate = (
  collection: string,
  primaryKey: string,
  relationshipName: string,
  relatedCollection: string,
  relatedKey: string
) => api().associate({ collection, primaryKey, relationshipName, relatedCollection, relatedKey })

export const disassociate = (collection: string, primaryKey: string, relationshipName: string, relatedKey: string) =>
  api().disassociate({ collection, primaryKey, relationshipName, relatedKey })
