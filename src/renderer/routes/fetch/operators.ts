/** How a condition operator takes its value. */
export type OperatorValueKind = 'text' | 'list' | 'number' | 'none'

export type ConditionOperator = { value: string; label: string; kind: OperatorValueKind; group: string }

/** Condition operators offered by the builder and the tree editor, grouped for display. */
export const conditionOperators: ConditionOperator[] = [
  { value: 'eq', label: 'equals', kind: 'text', group: 'Compare' },
  { value: 'ne', label: 'does not equal', kind: 'text', group: 'Compare' },
  { value: 'gt', label: 'greater than', kind: 'text', group: 'Compare' },
  { value: 'ge', label: 'greater or equal', kind: 'text', group: 'Compare' },
  { value: 'lt', label: 'less than', kind: 'text', group: 'Compare' },
  { value: 'le', label: 'less or equal', kind: 'text', group: 'Compare' },
  { value: 'in', label: 'is one of', kind: 'list', group: 'Compare' },
  { value: 'not-in', label: 'is not one of', kind: 'list', group: 'Compare' },
  { value: 'like', label: 'like', kind: 'text', group: 'Text' },
  { value: 'not-like', label: 'not like', kind: 'text', group: 'Text' },
  { value: 'begins-with', label: 'begins with', kind: 'text', group: 'Text' },
  { value: 'ends-with', label: 'ends with', kind: 'text', group: 'Text' },
  { value: 'null', label: 'is empty', kind: 'none', group: 'Empty' },
  { value: 'not-null', label: 'is not empty', kind: 'none', group: 'Empty' },
  { value: 'eq-userid', label: 'equals current user', kind: 'none', group: 'User' },
  { value: 'ne-userid', label: 'does not equal current user', kind: 'none', group: 'User' },
  { value: 'on', label: 'on date', kind: 'text', group: 'Date' },
  { value: 'on-or-before', label: 'on or before', kind: 'text', group: 'Date' },
  { value: 'on-or-after', label: 'on or after', kind: 'text', group: 'Date' },
  { value: 'today', label: 'today', kind: 'none', group: 'Date' },
  { value: 'yesterday', label: 'yesterday', kind: 'none', group: 'Date' },
  { value: 'tomorrow', label: 'tomorrow', kind: 'none', group: 'Date' },
  { value: 'this-week', label: 'this week', kind: 'none', group: 'Date' },
  { value: 'this-month', label: 'this month', kind: 'none', group: 'Date' },
  { value: 'this-year', label: 'this year', kind: 'none', group: 'Date' },
  { value: 'last-week', label: 'last week', kind: 'none', group: 'Date' },
  { value: 'last-month', label: 'last month', kind: 'none', group: 'Date' },
  { value: 'last-year', label: 'last year', kind: 'none', group: 'Date' },
  { value: 'last-x-days', label: 'in the last X days', kind: 'number', group: 'Date' },
  { value: 'next-x-days', label: 'in the next X days', kind: 'number', group: 'Date' },
  { value: 'last-x-months', label: 'in the last X months', kind: 'number', group: 'Date' },
  { value: 'next-x-months', label: 'in the next X months', kind: 'number', group: 'Date' },
  { value: 'older-x-days', label: 'older than X days', kind: 'number', group: 'Date' }
]

export const operatorGroups = [...new Set(conditionOperators.map((item) => item.group))]

export function operatorKind(value: string | undefined): OperatorValueKind {
  return conditionOperators.find((item) => item.value === value)?.kind ?? 'text'
}

export function operatorLabel(value: string | undefined) {
  return conditionOperators.find((item) => item.value === value)?.label ?? value ?? ''
}
