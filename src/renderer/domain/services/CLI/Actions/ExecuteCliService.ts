import { CliData } from '../../../interfaces/CliData'
import { CliResponse, CliResponseType } from '../../../interfaces/CliResponse'
import { getErrorResponse } from '../CliResponseUtil'
import { STR_ERROR_OCCURRED } from '../../../helpers/strings'
import { fetchPreview } from '@/lib/fetchPreview'
import { countFetchRows, downloadFetchRows, exportFetchRows } from '@/lib/fetchAll'

export const handleCrmExecuteActions = async (
  cliData: CliData,
  options?: { signal?: AbortSignal; onProgress?: (rows: number) => void }
) => {
  const cliResponse: CliResponse = { message: '', success: false, type: CliResponseType.None }
  try {
    switch (cliData.target.toLowerCase()) {
      case 'fetchxml': { //r
        const params = cliData.actionParams ?? []
        const count = params.some((param) => param.name.toLowerCase() === 'count')
        const exportParam = params.find((param) => param.name.toLowerCase() === 'export')
        if (count && exportParam) throw new Error('Choose either --count or --export json|csv.')
        if (exportParam && !['json', 'csv'].includes(String(exportParam.value).toLowerCase())) {
          throw new Error('Choose --export json or --export csv.')
        }
        if (cliData.steps == null || cliData.steps.length === 0) {
          cliResponse.type = CliResponseType.RequestAdditionalMultiLineUserInput
          cliResponse.response = ''
          cliResponse.userInputMessage = 'Please paste Fetch XML here.'
        } else if (count) {
          const total = await countFetchRows(cliData.steps[0].text, options)
          cliResponse.type = CliResponseType.TEXT
          cliResponse.message = `Complete result-row count: ${total}. Live changes during paging may affect this result.`
          cliResponse.response = total
        } else if (exportParam) {
          const rows = await exportFetchRows(cliData.steps[0].text, options)
          downloadFetchRows(rows, String(exportParam.value).toLowerCase() as 'json' | 'csv')
          cliResponse.type = CliResponseType.TEXT
          cliResponse.message = `Prepared ${rows.length} result rows; download requested. Live changes during paging may affect this result.`
        } else {
          cliResponse.response = await fetchPreview(cliData.steps[0].text, options?.signal)
          cliResponse.message = 'Showing returned rows only; a full result count is not available from this preview.'
          cliResponse.type = CliResponseType.Table
          cliResponse.success = true
        }

        break
      }
    }
    cliResponse.success = true
  } catch (error: any) {
    console.log(error)
    return getErrorResponse(`${STR_ERROR_OCCURRED} ${error.message}`)
  }
  return cliResponse
}
