import { handleCrmOpenActions } from '../CLI/Actions/OpenCliService'
import { handleCrmCreateActions, handleCrmUpdateActions } from './Actions/WriteCliService'
import { handleCrmGetActions } from '../CLI/Actions/GetCliService'
import { handleCrmAddActions } from '../CLI/Actions/AddCliService'
import { handleCrmRemoveActions } from '../CLI/Actions/RemoveCliService'
import { handleCrmExecuteActions } from '../CLI/Actions/ExecuteCliService'
import IsEmpty from '../../helpers/isEmpty'

import { CliResponse, CliResponseType } from '../../interfaces/CliResponse'

export const PerformCrmAction = async (
  cliData: any,
  options?: { signal?: AbortSignal; onProgress?: (rows: number) => void }
): Promise<CliResponse> => {
  let cliResponse: CliResponse = {
    type: CliResponseType.None,
    message: '',
    success: false,
    response: null
  }

  if (IsEmpty(cliData) || IsEmpty(cliData.action)) return cliResponse

  const action = cliData.action

  switch (action.toLowerCase()) {
    case 'open':
      cliResponse = await handleCrmOpenActions(cliData)
      break

    case 'execute':
      cliResponse = await handleCrmExecuteActions(cliData, options)
      break

    case 'create':
      cliResponse = await handleCrmCreateActions(cliData)
      break

    case 'update':
      cliResponse = await handleCrmUpdateActions(cliData)
      break

    case 'get':
      cliResponse = await handleCrmGetActions(cliData)
      break

    case 'add':
      cliResponse = await handleCrmAddActions(cliData)
      break

    case 'remove':
      cliResponse = await handleCrmRemoveActions(cliData)
      break
  }

  return cliResponse
}
