import { CliData } from '../../../interfaces/CliData'
import { CliResponse, CliResponseType } from '../../../interfaces/CliResponse'
import { getErrorResponse } from '../CliResponseUtil'
import { STR_ERROR_OCCURRED } from '../../../helpers/strings'
import { fetchPreview } from '@/lib/fetchPreview'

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
          cliResponse.response = await fetchPreview(cliData.steps[0].text)
          cliResponse.message = 'Showing returned rows only; a full result count is not available from this preview.'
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
