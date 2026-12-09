import { expect, test } from 'vitest'
import { ConditionOperatorType } from '../interfaces/ConditionOperatorType'
import {
  getAttValueFromAttQueryInfo,
  getConditionOperatorType,
  getConditionWhenQueryFunction,
  getFunctionDefinitionCaseInsensitive,
  getODataCondition,
  parseParamValueByType
} from './QueryHelper'

test('test getODataCondition for ne null ', () => {
  const attParamValue = 'ne null'
  const attributeMetadata: any = { AttributeType: 'String', LogicalName: 'firstname' }

  const expectedODataCondition = 'firstname ne null'
  expect(getODataCondition(attParamValue, attributeMetadata)).toBe(expectedODataCondition)
})

test('test getODataCondition for startswith ', () => {
  const attQueryInfo = 'startswith Rama'
  const attributeMetadata: any = { AttributeType: 'String', LogicalName: 'firstname' }

  const expectedODataCondition = "startswith(firstname,'rama')"
  expect(getODataCondition(attQueryInfo, attributeMetadata)).toBe(expectedODataCondition)
})

test('test getODataCondition for not startswith ', () => {
  const attQueryInfo = 'not startswith Rama'
  const attributeMetadata: any = { AttributeType: 'String', LogicalName: 'firstname' }

  const expectedODataCondition = "not startswith(firstname,'rama')"
  expect(getODataCondition(attQueryInfo, attributeMetadata)).toBe(expectedODataCondition)
})

test('test getAttValueFromAttQueryInfo to return attribute value', () => {
  const attQueryInfo = 'not contains Rama'

  const expectedAttValue = 'Rama'
  expect(getAttValueFromAttQueryInfo(attQueryInfo)).toEqual(expectedAttValue.toLowerCase())
})

test('test getAttValueFromAttQueryInfo when no attribute value and only condition', () => {
  const attQueryInfo = 'ne null'

  const expectedAttValue = ''
  expect(getAttValueFromAttQueryInfo(attQueryInfo)).toEqual(expectedAttValue.toLowerCase())
})

test('test getAttValueFromAttQueryInfo to return attribute value with spaces', () => {
  const attQueryInfo = 'not contains Rama Rao'

  const expectedAttValue = 'Rama Rao'
  expect(getAttValueFromAttQueryInfo(attQueryInfo)).toEqual(expectedAttValue.toLowerCase())
})

test('test getConditionOperatorType - Standard Query', () => {
  const conditionOperator = 'not Contains'
  const expectedConditionOperatorType = ConditionOperatorType.StandardQueryFunction

  expect(getConditionOperatorType(conditionOperator)).toEqual(expectedConditionOperatorType)
})

test('test getConditionOperatorType - Regular', () => {
  const conditionOperator = 'Ne Null'
  const expectedConditionOperatorType = ConditionOperatorType.Regular

  expect(getConditionOperatorType(conditionOperator)).toEqual(expectedConditionOperatorType)
})

test('test getConditionOperatorType - Query Function', () => {
  const conditionOperator = 'LastXHours'
  const expectedConditionOperatorType = ConditionOperatorType.QueryFunction

  expect(getConditionOperatorType(conditionOperator)).toEqual(expectedConditionOperatorType)
})

test('test getFunctionDefinitionCaseInsensitive - lastxhours', () => {
  const queryFunction = 'lastxhours'
  const expectedFunctionDefinitionName = 'LastXHours'

  expect(getFunctionDefinitionCaseInsensitive(queryFunction).Name).toEqual(expectedFunctionDefinitionName)
})

test('test parseParamValueByType - Collection(Edm.String)', () => {
  const paramType = 'Collection(Edm.String)'
  const paramValue = `"John","Jill"`

  const expectedParsedValue = "['John','Jill']"
  expect(parseParamValueByType(paramType, paramValue)).toEqual(expectedParsedValue)
})

test('test getConditionWhenQueryFunction - LastXHours', () => {
  const attributeMetadata: any = { AttributeType: 'DateTime', LogicalName: 'createdon' }

  const expectedCondition = "Microsoft.Dynamics.CRM.LastXHours(PropertyName='createdon',PropertyValue=1)"
  expect(getConditionWhenQueryFunction(attributeMetadata, 'lastxhours', '1')).toEqual(expectedCondition)
})
