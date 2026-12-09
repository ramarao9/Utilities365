import { CliData } from '../../../interfaces/CliData'
import { CliResponse, CliResponseType } from '../../../interfaces/CliResponse'
import { getErrorResponse } from '../CliResponseUtil'
import { executeFetchXml } from '../../../helpers/webAPIClientHelper'
import { extractContentFromText } from '../../../helpers/common'
import { getEntityMetadataBasic } from '../../CrmMetadataService'
import { EntityMetadata } from '../../../interfaces/EntityMetadata'
import { STR_ERROR_OCCURRED } from '../../../helpers/strings'

export const handleCrmExecuteActions = async (cliData: CliData) => {
  const cliResponse: CliResponse = { message: '', success: false, type: CliResponseType.None }
  try {
    switch (cliData.target.toLowerCase()) {
      case 'fetchxml': //r
        if (cliData.steps == null || cliData.steps.length === 0) {
          cliResponse.type = CliResponseType.RequestAdditionalMultiLineUserInput
          cliResponse.response = ''
          cliResponse.userInputMessage = 'Please paste Fetch XML here.'
        } else {
          cliResponse.response = await executeFetch(cliData)
          cliResponse.type = CliResponseType.Table
          cliResponse.success = true
        }

        break
    }
    cliResponse.success = true
  } catch (error: any) {
    console.log(error)
    return getErrorResponse(`${STR_ERROR_OCCURRED} ${error.message}`)
  }
  return cliResponse
}

const executeFetch = async (cliData: CliData) => {
  const cliStep = cliData.steps![0]
  const fetchXml: string = cliStep.text
  const entityNameTag = extractContentFromText(fetchXml, '<entity', '>')

  if (!entityNameTag) throw new Error('Please provide a valid FetchXml')

  const entityName = entityNameTag.replace('name=', '').replace(/"/g, '').replace(/'/g, '').trim()

  const entityMetadata = (await getEntityMetadataBasic(entityName)) as EntityMetadata

  const response = await executeFetchXml(entityMetadata.LogicalCollectionName, fetchXml)
  const responseData = response.value
  if (responseData && responseData.length > 0) {
    responseData.forEach(function (record: any) {
      delete record['@odata.etag']
    })
  }

  return { uniqueidattribute: entityMetadata.PrimaryIdAttribute, data: responseData }
}
