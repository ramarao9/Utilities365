import type { ActionParam, CliData, CliOutput } from '../interfaces/CliData'

const EMPTY_SPACE = ' '
const ACTION_PARAM_DELIMITER = '--'

/**
 * Parses a CLI line such as `get account --name "Contoso" --output table`
 * into action, target, parameters and output options.
 */
export function getCliData(userInput: string | null | undefined): CliData | null {
  if (!userInput || !userInput.trim()) return null

  let input = userInput.trim()

  // `$record=create account --name "ABC"` stores the result in a variable called `record`.
  let outputVariable: string | null = null
  if (input.startsWith('$')) {
    const eq = input.indexOf('=')
    if (eq !== -1) {
      outputVariable = input.substring(1, eq).trim()
      input = input.substring(eq + 1).trim()
    }
  }

  const action = firstToken(input) ?? input

  let actionParams: ActionParam[] | undefined
  let unnamedParam: string | undefined
  let cliOutput: CliOutput | null = null
  let target: string | null = null

  const firstSpace = input.indexOf(EMPTY_SPACE)
  if (firstSpace !== -1) {
    const withoutAction = input.substring(firstSpace).trim()
    target = firstToken(withoutAction)

    if (target === null) {
      target = withoutAction // no parameters
    } else {
      const paramsStr = withoutAction.substring(withoutAction.indexOf(EMPTY_SPACE)).trim()
      if (paramsStr.indexOf(ACTION_PARAM_DELIMITER) === -1) {
        unnamedParam = paramsStr // a single unnamed parameter
      } else {
        actionParams = parseActionParams(paramsStr)
      }
    }

    if (actionParams) {
      const outputIndex = actionParams.findIndex((p) => p.name?.toLowerCase() === 'output')
      if (outputIndex !== -1) {
        cliOutput = { render: true, format: actionParams[outputIndex].value ?? 'json' }
        actionParams.splice(outputIndex, 1)
      }
    }
  }

  return {
    rawInput: input,
    action,
    target: target as string,
    unnamedParam,
    actionParams,
    outputVariable,
    cliOutput: cliOutput as CliOutput
  }
}

function firstToken(text: string): string | null {
  const i = text.indexOf(EMPTY_SPACE)
  return i === -1 ? null : text.substring(0, i)
}

function parseActionParams(paramsStr: string): ActionParam[] {
  const parts = paramsStr.trim().split(ACTION_PARAM_DELIMITER)
  if (parts.length > 1) parts.shift()

  return parts.map((part) => {
    const space = part.indexOf(EMPTY_SPACE)
    if (space === -1) return { name: part, value: null }
    return {
      name: part.substring(0, space),
      value: part.substring(space).replace(/["]+/g, '').trim()
    }
  })
}
