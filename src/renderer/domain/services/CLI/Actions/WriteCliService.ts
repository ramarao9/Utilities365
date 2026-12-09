import IsEmpty from '../../../helpers/isEmpty'
import { create, update, retrieveAll } from '../../../helpers/webAPIClientHelper'
import { ActionParam, CliData } from '../../../interfaces/CliData'
import { CliResponse, CliResponseType } from '../../../interfaces/CliResponse'
import { EntityMetadata, PicklistMetadata, Option, OptionData } from '../../../interfaces/EntityMetadata'
import { getErrorResponse } from '../CliResponseUtil'
import {
  getActionParam,
  removeActionParam,
  getArrayFromCSV,
  hasActionParam,
  getReferencingEntityNavPropertyName,
  isValidGuid
} from '../../../helpers/common'
import { getEntityMetadataBasic, getEntity } from '../../CrmMetadataService'

import { STR_ERROR_OCCURRED } from '../../../helpers/strings'
import { EntityReference } from '../../../interfaces/EntityReference'
import { ActivityParty, ParticipationTypeMask } from '../../../interfaces/Entities/ActivityParty'
import { PartyList } from '../../../interfaces/Entities/PartyList'

export const handleCrmCreateActions = async (cliData: CliData) => {
  const cliResponse: CliResponse = { message: '', success: false, type: CliResponseType.None }

  try {
    const createResponse = await createRecord(cliData)
    cliResponse.success = true
    cliResponse.message = `Created! Id:${createResponse}`
    cliResponse.response = createResponse
  } catch (error: any) {
    console.log(error)
    return getErrorResponse(`${STR_ERROR_OCCURRED} ${error.message}`)
  }

  return cliResponse
}

export const handleCrmUpdateActions = async (cliData: CliData) => {
  const cliResponse: CliResponse = { message: '', success: false, type: CliResponseType.None }

  try {
    const hasSelectParam = hasActionParam('select', cliData.actionParams)

    const updateResponse = await updateRecord(cliData)
    cliResponse.success = true
    cliResponse.message = 'Update successfull!'
    cliResponse.response = updateResponse

    if (hasSelectParam) {
      cliResponse.type = CliResponseType.JSON
    }
  } catch (error: any) {
    console.log(error)
    return getErrorResponse(`${STR_ERROR_OCCURRED} ${error.message}`)
  }

  return cliResponse
}

const createRecord = async (cliData: CliData) => {
  const targetEntityMetadata: EntityMetadata = await getEntity(cliData.target)

  const createRequest = await getRequestBody(targetEntityMetadata, cliData)

  const recordId = await create(createRequest, targetEntityMetadata.LogicalCollectionName)

  return recordId
}

const updateRecord = async (cliData: CliData) => {
  const targetEntityMetadata: EntityMetadata = await getEntity(cliData.target)

  if (!cliData.actionParams) throw new Error(`Please provide the attributes that needed to be updated and try again.`)

  const idParam = getActionParam('id', cliData.actionParams)
  if (!idParam) throw new Error('Please provide the id parameter for the record that needs to be updated')

  cliData.actionParams = removeActionParam('id', cliData.actionParams)
  if (cliData.actionParams.length === 0) throw new Error('Please provide one or more attributes that need to be updated.')

  let prefer
  let selectAttributes
  const selectParam = getActionParam('select', cliData.actionParams)
  if (selectParam) {
    cliData.actionParams = removeActionParam('select', cliData.actionParams) //remove the select parameter so the update request doesn't include this

    selectAttributes = getArrayFromCSV(selectParam.value)
    prefer = 'return=representation'
  }

  const updateRequest = await getRequestBody(targetEntityMetadata, cliData)
  const updateResponse = await update(
    idParam.value,
    updateRequest,
    targetEntityMetadata.LogicalCollectionName,
    prefer,
    selectAttributes
  )

  return updateResponse
}

const getRequestBody = async (targetEntityMetadata: EntityMetadata, cliData: CliData) => {
  const createRequest: any = {}

  const attributesMetadata = targetEntityMetadata.Attributes

  const picklistAttributes = targetEntityMetadata.PicklistAttributes

  const dateTimeAttributes = targetEntityMetadata.DateTimeAttributes

  const lookupAttributes = targetEntityMetadata.LookupAttributes

  if (cliData.actionParams != null) {
    for (let i = 0; i < cliData.actionParams.length; i++) {
      const param: ActionParam = cliData.actionParams[i]
      if (param != null && param.name != null && param.value != null) {
        const attributeValue: string = param.value
        const attributeLogicalName: string = param.name.toLowerCase()
        const attributeMetadata = attributesMetadata?.find((x) => x.LogicalName === attributeLogicalName)

        if (attributeMetadata == null)
          throw new Error(`Invalid attribute ${attributeLogicalName}. Please check the attribute and try again`)

        if (attributeValue === 'null') {
          createRequest[attributeLogicalName] = null
          continue
        }

        const attributeType: string = attributeMetadata['AttributeType']

        switch (attributeType.toLowerCase()) {
          case 'datetime':
            const isValid: boolean = isValidDate(attributeValue)
            if (!isValid) {
              throw new Error(
                `Invalid date format for ${attributeLogicalName}. Please specify it in a valid format and try again.`
              )
            }

            const attributeDateTimeMetadata = dateTimeAttributes.find((x) => x.LogicalName === attributeLogicalName)
            const dateTimeBehavior: string = attributeDateTimeMetadata!.DateTimeBehavior.Value
            if (dateTimeBehavior.toLowerCase() === 'dateonly') {
              createRequest[attributeLogicalName] = formatDate(attributeValue)
            } else {
              createRequest[attributeLogicalName] = new Date(attributeValue).toISOString()
            }

            break

          case 'integer':
            const attNumberVal = getIntegerIfValid(attributeValue)
            if (attributeValue != null && attNumberVal == null) {
              throw new Error(
                `Invalid integer format for ${attributeLogicalName}. Please specify it in a valid format and try again.`
              )
            }
            createRequest[attributeLogicalName] = attNumberVal
            break

          case 'decimal':
          case 'double':
          case 'money':
            const floatVal = getFloatIfValid(attributeValue)
            if (attributeValue != null && floatVal == null) {
              throw new Error(
                `Invalid ${attributeType} format for ${attributeLogicalName}. Please specify it in a valid format and try again.`
              )
            }
            createRequest[attributeLogicalName] = floatVal
            break

          case 'picklist':
            const attributePicklistmetadata = picklistAttributes.find((x) => x.LogicalName === attributeLogicalName)
            const selectedCode = selectedPickList(attributePicklistmetadata!, attributeValue)
            if (selectedCode === -1) {
              const availableOptionsJSON = getAvailableOptionsJSON(attributePicklistmetadata!)
              throw new Error(
                `Invalid Picklist value for ${attributeLogicalName}. Please specify one of the following values ${availableOptionsJSON} and try again.`
              )
            }
            createRequest[attributeLogicalName] = selectedCode
            break

          case 'boolean':
            createRequest[attributeLogicalName] =
              attributeValue.toLowerCase() === 'y' ||
              attributeValue.toLowerCase() === 'true' ||
              attributeValue.toLowerCase() === '1'
            break

          case 'customer':
          case 'lookup':
            const lookup = ParseLookupStringIntoEntityReference(attributeValue)!
            const attributeLookupMetadata = lookupAttributes.find((x) => x.LogicalName === attributeLogicalName)
            let targetGuid = lookup.id
            let targetLookupEntity = lookup.logicalname

            if (attributeType.toLowerCase() === 'lookup' && attributeLookupMetadata!.Targets.length === 1) {
              targetLookupEntity = attributeLookupMetadata!.Targets[0]
            } else {
              if (targetLookupEntity == null || targetLookupEntity === '') {
                const possibleTargets = attributeLookupMetadata!.Targets.join(',')

                throw new Error(
                  `Unable to determine the target lookup entity for ${attributeLogicalName}. Please specify one of the following values ${possibleTargets} in the format entityLogicalName_id e.g. campaign_ab37ae59-afe4-eb11-bacb-0022480860c9 and try again.`
                )
              }
            }

            const targetLookupEntityMetadata = (await getEntityMetadataBasic(targetLookupEntity)) as EntityMetadata
            const targetEntityPrimaryIdAttribute = targetLookupEntityMetadata.PrimaryIdAttribute
            const targetEntityPrimaryNameAttribute = targetLookupEntityMetadata.PrimaryNameAttribute
            const targetEntityCollectionName = targetLookupEntityMetadata.LogicalCollectionName

            const guidIsValid = isValidGuid(targetGuid)
            if (!guidIsValid) {
              let filter: string = `${targetEntityPrimaryNameAttribute} eq '${attributeValue}'`
              if (attributeValue.indexOf('$filter') !== -1) {
                filter = attributeValue.replace('$filter=', '')
              }
              const retrieveResp = await retrieveAll(targetEntityCollectionName, [targetEntityPrimaryIdAttribute], filter)
              if (retrieveResp.value != null && retrieveResp.value.length === 1) {
                const targetEnt: any = retrieveResp.value[0]
                targetGuid = targetEnt[targetEntityPrimaryIdAttribute]
              } else {
                continue
              }
            }
            if (targetGuid != null) {
              const navigationProperty = getReferencingEntityNavPropertyName(
                targetLookupEntity,
                attributeLogicalName,
                targetEntityMetadata.ManyToOneRelationships
              )
              createRequest[`${navigationProperty}@odata.bind`] = `${targetEntityCollectionName}(${targetGuid})`
            }
            break

          case 'partylist':
            const activityParties = await buildActivityParties(
              targetEntityMetadata.LogicalName,
              attributeLogicalName,
              attributeValue
            )
            if (activityParties == null)
              throw new Error(
                `Unable to parse the value provided for ${attributeLogicalName} into a Party List. Please try in the following format 'targetentity1_targetguid1|targetentity2_targetguid2' e.g. contact_49a0e5b9-88df-e311-b8e5-6c3be5a8b200|account_6FEF4DE5-9B40-496E-B4BE-71CDBE16B664.`
              )
            createRequest[attributeLogicalName] = activityParties
            break

          default:
            createRequest[attributeLogicalName] = attributeValue === 'null' ? null : attributeValue
            break
        }
      }
    }
  }

  return createRequest
}

const getNavigationPropertyForActivityParty = async (entity: string) => {
  const activityPartyEntityMetadata: EntityMetadata = await getEntity('activityparty')

  const entityActivityPartyRelationship = activityPartyEntityMetadata.ManyToOneRelationships.find(
    (x) => x.ReferencedEntity === entity
  )

  if (entityActivityPartyRelationship == null) return null

  const navigationproperty = entityActivityPartyRelationship.ReferencedEntityNavigationPropertyName
  return navigationproperty
}

const buildActivityParties = async (entity: string, partyListAttribute: string, attributeValue: string) => {
  const delimitedparties = attributeValue.split('|')

  const partyList: PartyList = {}

  const activityParties: Array<ActivityParty> = []

  for (let i = 0; i < delimitedparties.length; i++) {
    const delimitedParty = delimitedparties[i]

    const entityReference = ParseLookupStringIntoEntityReference(delimitedParty)

    const targetEntityMetadata = await getEntityMetadataBasic(entityReference!.logicalname)

    const participationTypeMask = getParticipationTypeMask(entity, partyListAttribute)
    const activityparty: ActivityParty = {
      'partyid@odata.bind': `/${targetEntityMetadata.EntitySetName}(${entityReference?.id})`,
      participationtypemask: participationTypeMask
    }
    activityParties.push(activityparty)
  }

  if (activityParties.length === 0) return null

  const navigationProperty = await getNavigationPropertyForActivityParty(entity)
  if (navigationProperty == null) return null

  partyList[navigationProperty] = activityParties

  return partyList
}

const getParticipationTypeMask = (entity: string, partyListAttribute: string): number => {
  switch (partyListAttribute) {
    case 'to':
      return ParticipationTypeMask.ToRecipient

    case 'cc':
      return ParticipationTypeMask.CCRecipient

    case 'bcc':
      return ParticipationTypeMask.BCCRecipient
  }

  if (partyListAttribute.toLowerCase().includes('customer')) {
    return ParticipationTypeMask.Customer
  }

  if (partyListAttribute.toLowerCase().includes('owner')) {
    return ParticipationTypeMask.Owner
  }

  return -1
}

//Formats date to yyyy-MM-dd
function formatDate(date: string) {
  const d = new Date(date)
  const year = d.getFullYear()
  let month = '' + (d.getMonth() + 1)
  let day = '' + d.getDate()

  if (month.length < 2) month = '0' + month
  if (day.length < 2) day = '0' + day

  return [year, month, day].join('-')
}

function isValidDate(dateStr: string): boolean {
  const parsedDate = Date.parse(dateStr)
  return !isNaN(parsedDate)
}

function getIntegerIfValid(numberStr: string) {
  const numberVal = parseInt(numberStr)

  if (isNaN(numberVal)) {
    return null
  }

  return numberVal
}

function getFloatIfValid(floatStr: string) {
  const floatVal = parseFloat(floatStr)
  return isNaN(floatVal) ? null : floatVal
}

function selectedPickList(attributePicklistmetadata: PicklistMetadata, value: string): number {
  let selectedCode: number = -1

  const options: Array<Option> = attributePicklistmetadata.OptionSet.Options

  const optionSetCode = parseInt(value)

  if (isNaN(optionSetCode)) {
    const option = options.find((x) => x.Label.UserLocalizedLabel.Label.toLowerCase() === value.toLowerCase())
    if (option != null) {
      selectedCode = option.Value
    }
  } else {
    const option = options.find((x) => x.Value === optionSetCode)
    if (option != null) {
      selectedCode = optionSetCode
    }
  }

  return selectedCode
}

function getAvailableOptionsJSON(attributePicklistmetadata: PicklistMetadata): string {
  const availableOptions = Array<OptionData>()
  attributePicklistmetadata.OptionSet.Options.forEach((option) => {
    const optionData = { Label: option.Label.UserLocalizedLabel.Label, Value: option.Value }
    availableOptions.push(optionData)
  })
  const optionsJSON: string = JSON.stringify(availableOptions)
  return optionsJSON
}

export const ParseLookupStringIntoEntityReference = (lookupString: string): EntityReference | undefined => {
  if (IsEmpty(lookupString)) return undefined

  const lookupArr = lookupString.split('_')

  const logicalName = lookupArr.length === 2 ? lookupArr[0] : ''
  const id = lookupArr.length === 2 ? lookupArr[1] : lookupArr[0]

  const lookup: EntityReference = { logicalname: logicalName, id: id, name: '' }
  return lookup
}

export default handleCrmCreateActions
