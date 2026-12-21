import { describe, expect, it } from 'vitest'
import { explainMessages, extractJson, generateMessages, generateSystemPrompt, repairMessages } from './prompts'

describe('extractJson', () => {
  it('reads plain, fenced and chatty replies', () => {
    expect(extractJson('{"top":5}')).toEqual({ top: 5 })
    expect(extractJson('```json\n{"columns":["name"]}\n```')).toEqual({ columns: ['name'] })
    expect(extractJson('Sure! Here you go: {"a":{"b":"}"}} Hope that helps {"x":1}')).toEqual({ a: { b: '}' } })
  })

  it('tolerates trailing commas', () => {
    expect(extractJson('{"columns":["name",],}')).toEqual({ columns: ['name'] })
  })

  it('closes brackets a small model forgot', () => {
    expect(extractJson('{"columns":["name"')).toEqual({ columns: ['name'] })
    // Real reply from qwen2.5-3b: the final brace is missing.
    expect(
      extractJson(
        '{"columns":["name"],"filter":{"type":"and","conditions":[]},"orders":[{"attribute":"createdon","descending":true}],"top":50'
      )
    ).toMatchObject({ top: 50 })
  })

  it('explains missing or cut-off JSON', () => {
    expect(() => extractJson('I cannot help with that.')).toThrow(/did not return a JSON/)
    expect(() => extractJson('{"columns":["na')).toThrow(/incomplete/)
    expect(() => extractJson('{"a":1]}')).toThrow(/incomplete/)
  })
})

describe('messages', () => {
  it('includes the operator list and today in the system prompt', () => {
    const prompt = generateSystemPrompt()
    expect(prompt).toContain('last-x-days')
    expect(prompt).toContain(new Date().toISOString().slice(0, 10))
  })

  it('builds generate, repair and explain conversations', () => {
    const first = generateMessages('Table: account', 'active accounts')
    expect(first.map((m) => m.role)).toEqual(['system', 'user'])
    expect(first[1].content).toContain('Request: active accounts')
    const repair = repairMessages(first, '{"bad":1}', ['Unknown column "x"'])
    expect(repair.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user'])
    expect(repair[3].content).toContain('- Unknown column "x"')
    expect(explainMessages('<fetch/>', 'name = Account Name')[1].content).toContain('Friendly names')
  })
})
