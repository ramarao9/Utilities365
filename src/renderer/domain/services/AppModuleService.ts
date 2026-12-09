import { metadataCache } from '@/store/metadataCache'
import { AppModule } from '../interfaces/Entities/AppModule'
import { retrieveMultiple } from '../helpers/webAPIClientHelper'

export const getAppModules = async () => {
  const appModules: AppModule[] = []
  const appModulesFromStore: AppModule[] = getAppModulesFromStore()
  if (appModulesFromStore && appModulesFromStore.length > 0) {
    return appModulesFromStore
  }

  const retrieveMultipleRequest = {
    collection: 'appmodules',
    filter: `statecode eq 0`,
    select: ['appmoduleid', 'name']
  }

  const retrieveMultipleResp = await retrieveMultiple(retrieveMultipleRequest)
  const responseData: any = retrieveMultipleResp.value
  responseData.forEach((entity: any) => {
    const appModule: AppModule = { name: entity.name, id: entity.appmoduleid }
    appModules.push(appModule)
  })

  if (appModules.length > 0) {
    updateAppsInStore(appModules)
  }

  return appModules
}

function getAppModulesFromStore() {
  return metadataCache.get().apps
}

function updateAppsInStore(appModules: AppModule[]) {
  metadataCache.set({ apps: appModules })
}
