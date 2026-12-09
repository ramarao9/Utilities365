import { CliData, ActionParam } from '../../../interfaces/CliData'
import { CliResponse, CliResponseType } from '../../../interfaces/CliResponse'
import {
  retrieveMultiple,
  retrieveEntitites,
  retrieveEntity,
  retrieveAttribute,
  retrieveAttributes,
  executeUnboundFunction,
  executeFetchXml
} from '../../../helpers/webAPIClientHelper'
import { getErrorResponse } from '../CliResponseUtil'
import { getArrayFromCSV, getParamVal, getFirstLabelFromLocalizedLabels, isValidGuid } from '../../../helpers/common'
import { getEntityMetadataBasic } from '../../CrmMetadataService'
import { STR_ERROR_OCCURRED } from '../../../helpers/strings'

import { EntityMetadata } from '../../../interfaces/EntityMetadata'

import {
  getTypeQueryParam,
  getExpandQueryParam,
  getAlternateKey,
  getActionParam,
  getPrimaryIdAttribute,
  getFilterWhenAttributes,
  getOptionSetLabelValues,
  hasActionParamVal,
  parseQueryFunctionInFilterIfAny,
  buildFilterUsingAttributeParams
} from '../../../helpers/QueryHelper'
import { deleteODataProperties } from '../../../helpers/metadatautil'
import { getFetchXml } from '../../ViewService'
import { removeODataTagsOnCollection } from '../../../helpers/cliutil'

export const handleCrmGetActions = async (cliData: CliData) => {
  const cliResponse: CliResponse = { message: '', success: false, type: CliResponseType.JSON }

  try {
    let responseData = null
    switch (cliData.target.toLowerCase()) {
      case 'entity':
        responseData = await getEntity(cliData)
        cliResponse.response = responseData
        break

      case 'entities':
        responseData = await getEntities(cliData)
        cliResponse.type = CliResponseType.Table
        cliResponse.response = cleanEntitiesData(cliData.actionParams as ActionParam[], responseData)
        break

      case 'attribute':
      case 'attributes':
        responseData = await getAttributeData(cliData)

        if (cliData.target.toLowerCase() === 'attributes') {
          cliResponse.response = cleanAttributesData(cliData.actionParams as ActionParam[], responseData)
          cliResponse.type = CliResponseType.Table
        } else {
          cliResponse.response = responseData
        }

        break

      case 'org-detail':
        responseData = await getOrgDetail()
        cliResponse.response = responseData
        break

      default:
        responseData = await getRecords(cliData)
        cliResponse.type = CliResponseType.Table
        cliResponse.response = { uniqueidattribute: getPrimaryIdAttribute(cliData.target), data: responseData }
        break
    }

    cliResponse.success = true
  } catch (error: any) {
    console.log(error)
    return getErrorResponse(`${STR_ERROR_OCCURRED} ${error.message}`)
  }

  return cliResponse
}

const getEntity = async (cliData: CliData) => {
  const actionParams = cliData.actionParams
  if (actionParams == null)
    throw new Error('Please specify the parameters and try again. Entity parameter must be provided at a minimum.')

  const entityParam = getActionParam('entity', actionParams)
  const propertiesParam = getActionParam('properties', actionParams)
  const expandParam = getActionParam('expand', actionParams)

  if (!entityParam || !entityParam.value)
    throw new Error(`Entity parameter to specify the entity cannot be empty. Please provide the parameter and try again`)

  const entityName = entityParam.value
  const entityMetadata = (await getEntityMetadataBasic(entityName)) as EntityMetadata
  const expandQueryParam = getExpandQueryParam(expandParam, undefined)

  const properties = propertiesParam ? getArrayFromCSV(propertiesParam.value) : undefined
  const retrieveEntityResponse: any = await retrieveEntity(
    `LogicalName='${entityMetadata.LogicalName}'`,
    properties,
    expandQueryParam
  )

  if (retrieveEntityResponse) {
    delete retrieveEntityResponse['@odata.context']
    delete retrieveEntityResponse['MetadataId']
    delete retrieveEntityResponse['oDataContext']
  }

  return retrieveEntityResponse
}

const getEntities = async (cliData: CliData) => {
  const actionParams = cliData.actionParams

  const namesParam = getActionParam('entities', actionParams)
  const propertiesParam = getActionParam('properties', actionParams)
  const filterParam = getActionParam('filter', actionParams)
  const properties = propertiesParam ? getArrayFromCSV(propertiesParam.value) : getDefaultEntityAttributes()
  const entities = namesParam ? getArrayFromCSV(namesParam.value) : undefined
  let filter = filterParam ? filterParam.value : ''
  if (entities) {
    for (let i = 0; i < entities.length; i++) {
      const entityMetadata = (await getEntityMetadataBasic(entities[i])) as EntityMetadata
      filter += `LogicalName eq '${entityMetadata.LogicalName}' or `
    }
    filter = filter.slice(0, -4) //removes the or condition for the last statement
  }

  const retrieveEntitiesResponse = await retrieveEntitites(properties, filter)
  return retrieveEntitiesResponse
}

const getAttributeData = async (cliData: CliData) => {
  const actionParams = cliData.actionParams
  if (actionParams == null) throw new Error('Please specify the parameters and try again.')

  const entityParam = getActionParam('entity', actionParams)
  const attributeParam = getActionParam('attribute', actionParams)
  const attributesParam = getActionParam('attributes', actionParams)
  const typeParam = getActionParam('type', actionParams)
  const propertiesParam = getActionParam('properties', actionParams)
  const retrieveAllProperties = hasActionParamVal('all', actionParams)
  const expandParam = getActionParam('expand', actionParams)
  const filterParam = getActionParam('filter', actionParams)

  if (!entityParam || !entityParam.value)
    throw new Error(`Entity parameter required. Please provide both the parameter and try again.`)

  const propertiesCSV = propertiesParam ? propertiesParam.value : undefined
  let properties = propertiesParam ? getArrayFromCSV(propertiesCSV) : getDefaultAttributeProperties()
  const type = getTypeQueryParam(typeParam)
  const expandQueryParam = getExpandQueryParam(expandParam, type)

  if (retrieveAllProperties) {
    properties = undefined //will return everything
  }

  if (cliData.target.toLowerCase() === 'attribute') {
    if (!attributeParam) throw new Error(`Attribute parameter required. Please provide both the parameter and try again.`)

    const retrieveAttributeResponse = await retrieveAttribute(
      getAlternateKey(entityParam.value),
      getAlternateKey(attributeParam.value),
      type,
      properties,
      expandQueryParam
    )

    if (retrieveAttributeResponse) {
      deleteODataProperties(retrieveAttributeResponse)
    }

    return retrieveAttributeResponse
  } else {
    let currentFilter = getParamVal(filterParam)
    if (attributesParam && attributesParam.value) {
      currentFilter = getFilterWhenAttributes(attributesParam.value, currentFilter)
    }

    const retrieveAttributesResponse = await retrieveAttributes(
      getAlternateKey(entityParam.value),
      type,
      properties,
      currentFilter,
      expandQueryParam
    )
    return retrieveAttributesResponse
  }
}

const filterOnDisplayNameOrLogicalName = (textToSearch: string, records: Array<any>): Array<any> => {
  if (!records || records.length === 0 || textToSearch === '' || textToSearch == null) return records

  textToSearch = textToSearch.toLowerCase()

  return records.filter(
    (x) =>
      (x.LogicalName && x.LogicalName.toLowerCase().includes(textToSearch)) ||
      (x.DisplayName && x.DisplayName.toLowerCase().includes(textToSearch))
  )
}

const cleanEntitiesData = (actionParams: ActionParam[], responseData: any): any => {
  let data: Array<any> = responseData.value.map((x: any) => {
    if (Object.hasOwn(x, 'DisplayName')) {
      const localizedLabels = x['DisplayName'].LocalizedLabels
      const label = getFirstLabelFromLocalizedLabels(localizedLabels)
      x['DisplayName'] = label
    }

    delete x.MetadataId

    return x
  })

  const containsParam = getActionParam('contains', actionParams)

  if (containsParam && containsParam.value) {
    const containsFilter = containsParam.value
    data = filterOnDisplayNameOrLogicalName(containsFilter, data)
  }

  const cleanedData = { uniqueidattribute: 'LogicalName', data: data }
  return cleanedData
}

const cleanAttributesData = (actionParams: ActionParam[], responseData: any): any => {
  let data: Array<any> = responseData.value.map((x: any) => {
    if (Object.hasOwn(x, 'DisplayName')) {
      const localizedLabels = x['DisplayName'].LocalizedLabels
      const label = getFirstLabelFromLocalizedLabels(localizedLabels)
      x['DisplayName'] = label
    }

    if (Object.hasOwn(x, 'OptionSet')) {
      const options = x['OptionSet'].Options
      const optionSetLabelValues = getOptionSetLabelValues(options)
      x['OptionSet'] = optionSetLabelValues
    }

    delete x.MetadataId
    delete x['@odata.type']
    return x
  })

  const containsParam = getActionParam('contains', actionParams)
  if (containsParam && containsParam.value) {
    const containsFilter = containsParam.value
    data = filterOnDisplayNameOrLogicalName(containsFilter, data)
  }

  const cleanedData = { uniqueidattribute: 'LogicalName', data: data }
  return cleanedData
}

const getRecords = async (cliData: CliData) => {
  const viewParam = getActionParam('view', cliData.actionParams)
  if (viewParam && viewParam.value) {
    const responseData = await getRecordsByfetchXml(cliData.target, viewParam.value)
    return responseData
  }

  const retrieveRequest = await getRequestBody(cliData)

  const retrieveResponse = await retrieveMultiple(retrieveRequest)

  const responseData = retrieveResponse.value
  removeODataTagsOnCollection(responseData)

  return responseData
}

const getRecordsByfetchXml = async (entityName: string, viewName: string) => {
  const fetchXml = await getFetchXml(viewName, entityName)
  if (!fetchXml) throw new Error(`Invalid view name provided. Please check the name and try again.`)

  const fetchXmlResponse = await executeFetchXml(entityName, fetchXml)
  const responseData = fetchXmlResponse.value
  removeODataTagsOnCollection(responseData)
  return responseData
}

//Returns the request body need to search Entity records
const getRequestBody = async (cliData: CliData) => {
  const actionParams = cliData.actionParams
  if (actionParams == null && !cliData.unnamedParam)
    throw new Error(`Provide either the id, name or parameters to filter the records for retrieval.`)

  const entityMetadata = (await getEntityMetadataBasic(cliData.target)) as EntityMetadata

  const isValidId = isValidGuid(cliData.unnamedParam)

  const selectParam = getActionParam('select', actionParams)
  const topParam = getActionParam('top', actionParams)
  const orderByParam = getActionParam('orderby', actionParams)
  const retrieveMultipleRequest: any = {}
  retrieveMultipleRequest.collection = entityMetadata.EntitySetName

  const filter = await getFilterForQuery(cliData, entityMetadata)
  if (filter === '') {
    retrieveMultipleRequest.top = 250 //Default records if no filter specified
  } else {
    retrieveMultipleRequest.filter = filter
  }

  if (selectParam != null && selectParam.value != null) {
    const attributesCSV = selectParam.value as string
    retrieveMultipleRequest.select = attributesCSV.split(',')
  } else {
    //only bring the Primary Attribute when no attributes provided
    retrieveMultipleRequest.select =
      entityMetadata.PrimaryNameAttribute && entityMetadata.LogicalName !== 'activityparty'
        ? [entityMetadata.PrimaryIdAttribute, entityMetadata.PrimaryNameAttribute]
        : [entityMetadata.PrimaryIdAttribute]
  }

  if (!isValidId && topParam != null && topParam.value != null) {
    retrieveMultipleRequest.top = topParam.value
  }

  if (orderByParam && orderByParam.value) {
    retrieveMultipleRequest.orderBy = orderByParam.value.split(',')
  }

  return retrieveMultipleRequest
}

const getFilterForQuery = async (cliData: CliData, entityMetadata: EntityMetadata) => {
  let odataFilter: string = ''
  const isValidId = isValidGuid(cliData.unnamedParam)

  const filterParam = getActionParam('filter', cliData.actionParams)

  if (cliData.unnamedParam) {
    odataFilter = isValidId
      ? `${entityMetadata.PrimaryIdAttribute} eq ${cliData.unnamedParam}`
      : `${entityMetadata.PrimaryNameAttribute} eq '${cliData.unnamedParam}'`
    return odataFilter
  }

  if (filterParam != null && filterParam.value != null) {
    odataFilter = parseQueryFunctionInFilterIfAny(filterParam.value)
    return odataFilter
  }

  if (cliData.actionParams) {
    odataFilter = await buildFilterUsingAttributeParams(entityMetadata, cliData.actionParams)
  }

  return odataFilter
}

const getOrgDetail = async () => {
  const parameters = {
    AccessType: "Microsoft.Dynamics.CRM.EndpointAccessType'Default'"
  }

  const orgDetailsResponse = await executeUnboundFunction('RetrieveCurrentOrganization', parameters)
  return orgDetailsResponse
}

const getDefaultEntityAttributes = (): Array<string> => {
  return ['DisplayName', 'LogicalName', 'ObjectTypeCode', 'PrimaryNameAttribute']
}

const getDefaultAttributeProperties = (): Array<string> => {
  return ['DisplayName', 'LogicalName', 'AttributeType']
}
