import { CliData } from '../../../interfaces/CliData'
import { CliResponse, CliResponseType } from '../../../interfaces/CliResponse'
import { getErrorResponse } from '../CliResponseUtil'
import { associate } from '../../../helpers/webAPIClientHelper'
import { getUser } from '../../SystemUserService'
import { getRoleId } from '../../RoleService'
import { STR_ERROR_OCCURRED } from '../../../helpers/strings'

import { getActionParam } from '../../../helpers/QueryHelper'

export const handleCrmAddActions = async (cliData: CliData) => {
  const cliResponse: CliResponse = { message: '', success: false, type: CliResponseType.None }

  try {
    switch (cliData.target.toLowerCase()) {
      case 'role':
        await addRoleToUser(cliData)
        cliResponse.message = `Role added successfully to the user`
        break
    }

    cliResponse.success = true
  } catch (error: any) {
    console.log(error)
    return getErrorResponse(`${STR_ERROR_OCCURRED} ${error.message}`)
  }

  return cliResponse
}

const addRoleToUser = async (cliData: CliData) => {
  const actionParams = cliData.actionParams
  if (actionParams == null)
    throw new Error('Please specify the parameters and try again. User and Role parameter must be provided.')

  const userParam = getActionParam('user', actionParams)
  const roleParam = getActionParam('role', actionParams)

  if (!userParam || !userParam.value)
    throw new Error(`User parameter cannot be empty. Please provide the parameter and try again`)

  if (!roleParam || !roleParam.value)
    throw new Error(`Role parameter cannot be empty. Please provide the parameter and try again`)

  const user = userParam.value
  const role = roleParam.value

  const systemuser: any = await getUser(user)
  const roleId = await getRoleId(role, systemuser._businessunitid_value)

  await associate('roles', roleId, 'systemuserroles_association', 'systemusers', systemuser.systemuserid)
}

export {}
