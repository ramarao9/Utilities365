import { retrieveMultiple } from '../helpers/webAPIClientHelper'

export const getRoleId = async (roleName: string, businessUnitId: string) => {
  const retrieveMultipleRequest = {
    collection: 'roles',
    filter: `name eq '${roleName}' and _businessunitid_value eq '${businessUnitId}'`,
    select: ['roleid']
  }

  const retrieveMultipleResp = await retrieveMultiple(retrieveMultipleRequest)

  const responseData: any = retrieveMultipleResp.value
  if (responseData.length === 0) {
    throw new Error(`No role with name ${roleName} exists. Please check the name and try again.`)
  } else if (responseData.length > 1) {
    throw new Error(`Multiple roles with the same name found. Please provide the role id instead and try again.`)
  }
  return responseData[0].roleid
}
