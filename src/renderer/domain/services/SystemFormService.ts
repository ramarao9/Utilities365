import { retrieveMultiple } from '../helpers/webAPIClientHelper'
import { SystemForm } from '../interfaces/Entities/SystemForm'
import { metadataCache } from '@/store/metadataCache'

export const getEntityForms = async (entityName: string) => {
  const systemForms: SystemForm[] = await getSystemEntityForms()

  const entityForms = systemForms.filter((x) => x.objectTypeCode === entityName)
  return entityForms
}

export const getSystemEntityForms = async () => {
  let systemForms: SystemForm[] = []
  const systemFormsFromStore: SystemForm[] = getSystemFormsFromStore()
  if (systemFormsFromStore && systemFormsFromStore.length > 0) {
    return systemFormsFromStore
  }

  const retrieveMultipleRequest = {
    collection: 'systemforms',
    filter: 'type eq 2', //FormType=Main
    select: ['formid', 'objecttypecode', 'name']
  }

  const retrieveMultipleResp = await retrieveMultiple(retrieveMultipleRequest)

  const responseData: any = retrieveMultipleResp.value
  if (responseData.length === 0) {
    throw new Error(`No forms exist.`)
  }

  systemForms = responseData.map((entity: any) => {
    const systemForm: SystemForm = { name: entity.name, formId: entity.formid, objectTypeCode: entity.objecttypecode }
    return systemForm
  })

  if (systemForms.length > 0) {
    updateSystemFormsInStore(systemForms)
  }

  return systemForms
}

function getSystemFormsFromStore() {
  return metadataCache.get().systemForms
}

function updateSystemFormsInStore(systemForms: SystemForm[]) {
  metadataCache.set({ systemForms })
}
