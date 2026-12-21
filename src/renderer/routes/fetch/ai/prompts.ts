import type { AiChatMessage } from '@shared/ipc'
import { conditionOperators } from '../operators'

const KIND_HINT = { text: 'one value', list: 'array of values', number: 'whole number', none: 'no value' } as const

const operatorList = () => conditionOperators.map((item) => `${item.value} (${item.label}; ${KIND_HINT[item.kind]})`).join(', ')

const today = () => new Date().toISOString().slice(0, 10)

export function generateSystemPrompt(): string {
  return `You turn a request into a JSON query description for Microsoft Dataverse FetchXML.
Reply with exactly one JSON object and nothing else: no explanation, no code fences.

JSON shape (omit keys you do not need):
{"columns": ["column", ...],
 "filter": {"type": "and" | "or", "conditions": [{"attribute": "column", "operator": "eq", "value": ...}], "filters": [nested filter, ...]},
 "links": [{"lookup": "lookup column", "columns": ["related column", ...], "filter": {same shape as filter}}],
 "orders": [{"attribute": "column", "descending": true | false}],
 "top": number of rows, only when the request limits rows}

Rules:
- Use only logical names that appear in the lists you are given. Never invent names.
- Operators: ${operatorList()}.
- Choice columns: use the number from the column's choices (for example 1, not "Accounting").
- Yes/no columns: 1 or 0. Dates: YYYY-MM-DD. Today is ${today()}.
- Lookup columns hold record ids. To filter or show columns of the related record (for example its name or email), add a link with that lookup and put the columns/filter inside the link.
- "contains" means operator like with the plain text as the value.
- statecode 0 is usually Active and 1 Inactive.
- Relative dates: use today, yesterday, this-week, this-month, this-year, last-week, last-month, last-year, last-x-days, next-x-days, last-x-months or older-x-days instead of computing dates.
- Add only the filters, sorting and top that the request asks for. Every condition in the request needs a matching filter. Do not copy values from the example.
- Place names (cities, states, countries) filter the matching address column.
- Include the columns the user asks to see. If none are named, include the primary name column and the columns the filters use.
- "columns", "filter", "links", "orders" and "top" are separate top-level keys.

Example for a contact table (yours will differ):
Request: contacts with no email whose company name contains contoso, created in the last 30 days, newest first, top 20
{"columns":["fullname","emailaddress1","createdon"],"filter":{"type":"and","conditions":[{"attribute":"emailaddress1","operator":"null"},{"attribute":"createdon","operator":"last-x-days","value":30}]},"links":[{"lookup":"parentcustomerid","columns":["name"],"filter":{"type":"and","conditions":[{"attribute":"name","operator":"like","value":"contoso"}]}}],"orders":[{"attribute":"createdon","descending":true}],"top":20}`
}

export function generateMessages(context: string, request: string): AiChatMessage[] {
  return [
    { role: 'system', content: generateSystemPrompt() },
    { role: 'user', content: `${context}\n\nRequest: ${request.trim()}\n\nJSON:` }
  ]
}

/** Follow-up turn asking the model to fix specific problems in its previous answer. */
export function repairMessages(previous: AiChatMessage[], answer: string, problems: string[]): AiChatMessage[] {
  return [
    ...previous,
    { role: 'assistant', content: answer },
    {
      role: 'user',
      content: `That JSON has problems:\n${problems.map((problem) => `- ${problem}`).join('\n')}\nReply with the corrected JSON object only.`
    }
  ]
}

export function explainMessages(xml: string, labels: string): AiChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You explain Microsoft Dataverse FetchXML queries to business users in plain English. Start with a one-sentence summary of what the query returns. Then use short bullet points for: columns shown, filters (say what each condition means; "eq-userid" means the current user), related tables joined, sorting and row limits. Use the friendly names provided. Do not repeat the XML and do not suggest changes.'
    },
    { role: 'user', content: `${labels ? `Friendly names:\n${labels}\n\n` : ''}FetchXML:\n${xml}` }
  ]
}

/**
 * Finds the JSON object in a model reply: strips code fences and surrounding prose, then
 * parses the first balanced {...}. Small models often drop the final brackets or leave
 * trailing commas, so both are repaired.
 */
export function extractJson(reply: string): unknown {
  const text = reply.replace(/```(?:json)?/gi, '')
  const start = text.indexOf('{')
  if (start < 0) throw new Error('The model did not return a JSON object.')
  const open: string[] = []
  let inString = false
  let escaped = false
  let end = -1
  for (let i = start; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{' || char === '[') open.push(char === '{' ? '}' : ']')
    else if (char === '}' || char === ']') {
      if (open.pop() !== char) break
      if (!open.length) {
        end = i
        break
      }
    }
  }
  let candidate: string
  if (end >= 0) candidate = text.slice(start, end + 1)
  else if (!inString && open.length) candidate = `${text.slice(start).trimEnd().replace(/,$/, '')}${open.reverse().join('')}`
  else throw new Error('The model returned incomplete JSON.')
  for (const attempt of [candidate, candidate.replace(/,\s*([}\]])/g, '$1')]) {
    try {
      return JSON.parse(attempt)
    } catch {
      /* try the next repair */
    }
  }
  throw new Error('The model returned JSON that could not be read.')
}
