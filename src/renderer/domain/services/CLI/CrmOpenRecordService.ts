import IsEmpty from '../../helpers/isEmpty'
import { getEntityMetadataBasic } from '../CrmMetadataService'

import { retrieveMultiple } from '../../helpers/webAPIClientHelper'
import { EntityMetadata } from '../../interfaces/EntityMetadata'

export async function getCRMRecord(cliData: any) {
  const entityMetadata: EntityMetadata | null = await getEntityMetadataBasic(cliData.target)

  if (entityMetadata == null)
    return { message: 'No entity found in crm that matches the Name. Please check the name and try again' }

  const entityFilter = getEntityFilter(entityMetadata, cliData)
  if (IsEmpty(entityFilter)) return { message: 'Please provide parameters for the record to filter the entity.' }

  const retrieveMultipleRequest = {
    collection: entityMetadata.LogicalCollectionName,
    select: [entityMetadata.PrimaryIdAttribute, entityMetadata.PrimaryNameAttribute],
    filter: entityFilter ?? undefined
  }

  const retrieveMultipleResponse = await retrieveMultiple(retrieveMultipleRequest)

  const results = await retrieveMultipleResponse.value

  if (results == null || results.length === 0) return { message: 'No match found' }

  if (results.length > 1) return { message: 'Multiple records found. Please refine the criteria and try again' }

  const entity: any = results[0]
  const id: any = entity[entityMetadata.PrimaryIdAttribute]
  const name: any = entity[entityMetadata.PrimaryNameAttribute]
  const resp: any = {
    entityReference: {
      id: id,
      logicalname: entityMetadata.LogicalName,
      entitySetName: entityMetadata.EntitySetName,
      name: name
    }
  }

  return resp
}

function getEntityFilter(entityMetadata: any, cliData: any) {
  if (IsEmpty(cliData.actionParams) && IsEmpty(cliData.unnamedParam)) return null

  if (!IsEmpty(cliData.unnamedParam)) return entityMetadata.PrimaryNameAttribute + " eq '" + cliData.unnamedParam + "'"

  const entityFilters: Array<any> = []
  cliData.actionParams.forEach((param: any) => {
    if (!IsEmpty(param.name) && !IsEmpty(param.value)) {
      entityFilters.push(param.name + " eq '" + param.value + "'")
    }
  })

  const entityFilter = entityFilters.length > 0 ? entityFilters.join(' and ') : null
  return entityFilter
}
