import { expect, test } from 'vitest'

import { isLastParamAttribute } from '../../../helpers/cliutil'
import { ActionParam } from '../../../interfaces/CliData'
import { CLI_ACTION_PARAMS_GET_COMMON_CONDITIONS, CLI_ACTION_PARAMS_GET_STRING_CONDITIONS } from '../Definitions/ActionParams/Get'
import { getVerbsWhenAttributeOnGetRecords } from './GetIntelliSenseService'

test('test if last ActionParam name is attribute', () => {
  const lastParam: ActionParam = { name: 'firstname', value: 'test' }
  const attributes: any = [{ LogicalName: 'firstname', EntityLogicalName: 'contact' }]

  expect(isLastParamAttribute(lastParam, attributes)).toBe(true)
})

test('test if condition operator verbs for cli return string operators when no value', () => {
  const lastParam: ActionParam = { name: 'firstname', value: '' }
  const attributes: any = [{ LogicalName: 'firstname', EntityLogicalName: 'contact', AttributeType: 'String' }]

  const stringConditions = CLI_ACTION_PARAMS_GET_COMMON_CONDITIONS.concat(CLI_ACTION_PARAMS_GET_STRING_CONDITIONS)

  expect(getVerbsWhenAttributeOnGetRecords(lastParam, attributes)).toEqual(stringConditions)
})
