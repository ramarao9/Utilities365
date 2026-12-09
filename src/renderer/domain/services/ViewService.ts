import { retrieveMultiple } from '../helpers/webAPIClientHelper'
import { ViewData, ViewType, EntityViewData } from '../interfaces/ViewData'

import { metadataCache } from '@/store/metadataCache'
import { getEntityMetadataBasic } from './CrmMetadataService'

export const getFetchXml = async (viewName: string, entityName: string) => {
  const entityViewData = await getEntityViews(entityName)

  const views = entityViewData.views
  const view = views.find((x) => x.name.toLowerCase() === viewName.toLowerCase())
  return view?.fetchXml
}

export const getEntityViews = async (entityName: string): Promise<EntityViewData> => {
  const entityMetadata = await getEntityMetadataBasic(entityName)
  const entityLogicalName = entityMetadata.LogicalName

  const entityViewData: EntityViewData = { entityName: entityLogicalName, views: [] }
  const entitiesViewData: EntityViewData[] = getEntitiesViewsFromStore()
  if (entitiesViewData && entitiesViewData.length > 0) {
    const matchedRecord = entitiesViewData.find((x) => x.entityName === entityLogicalName)
    if (matchedRecord) {
      entityViewData.views = matchedRecord.views
      return entityViewData
    }
  }

  const systemViews = await getSystemViews(entityLogicalName)
  const userViews = await getUserViews(entityLogicalName)

  let views = [...systemViews, ...userViews]
  views = views.filter((x) => x.name.indexOf('--') === -1)

  //Remove views with duplicate names
  const flags = new Set()
  views = views.filter((view) => {
    if (flags.has(view.name)) {
      return false
    }
    flags.add(view.name)
    return true
  })

  entityViewData.views = views

  //Update the store with the entity views so it's avilable later
  entitiesViewData.push(entityViewData)
  updateEntitiesViewDataInStore(entitiesViewData)

  return entityViewData
}

const getSystemViews = async (entityname: string): Promise<ViewData[]> => {
  const systemViews: ViewData[] = []

  const retrieveMultipleRequest = {
    collection: 'savedqueries',
    filter: `returnedtypecode eq '${entityname}'`,
    select: ['savedqueryid', 'name', 'fetchxml']
  }

  const retrieveMultipleResp = await retrieveMultiple(retrieveMultipleRequest)
  const responseData: any = retrieveMultipleResp.value
  responseData.forEach((entity: any) => {
    const view: ViewData = {
      name: entity.name,
      fetchXml: entity.fetchxml,
      id: entity.id,
      type: ViewType.SystemView
    }
    systemViews.push(view)
  })

  return systemViews
}

const getUserViews = async (entityname: string): Promise<ViewData[]> => {
  const userViews: ViewData[] = []

  const retrieveMultipleRequest = {
    collection: 'userqueries',
    filter: `returnedtypecode eq '${entityname}'`,
    select: ['userqueryid', 'name', 'fetchxml']
  }

  const retrieveMultipleResp = await retrieveMultiple(retrieveMultipleRequest)
  const responseData: any = retrieveMultipleResp.value
  responseData.forEach((entity: any) => {
    const view: ViewData = { name: entity.name, fetchXml: entity.fetchxml, id: entity.id, type: ViewType.UserView }
    userViews.push(view)
  })

  return userViews
}

function getEntitiesViewsFromStore() {
  return metadataCache.get().entitiesViewData
}

function updateEntitiesViewDataInStore(entitiesViewData: EntityViewData[]) {
  metadataCache.set({ entitiesViewData })
}
