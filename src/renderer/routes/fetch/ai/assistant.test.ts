// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TableSchema } from './schemaContext'

const mocks = vi.hoisted(() => ({ loadTableSchema: vi.fn(), chat: vi.fn(), cancel: vi.fn(), loadModel: vi.fn() }))
vi.mock('./schemaContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./schemaContext')>()),
  loadTableSchema: mocks.loadTableSchema
}))

import { explainFetchXml, generateFetchXml } from './assistant'

const account: TableSchema = {
  table: 'account',
  primaryId: 'accountid',
  primaryName: 'name',
  columns: [
    { name: 'accountid', type: 'Uniqueidentifier' },
    { name: 'name', type: 'String' },
    { name: 'statecode', type: 'State', options: [{ value: 0, label: 'Active' }] }
  ],
  lookups: []
}

const reply = (content: string, extra = {}) => ({ content, finishReason: 'stop', model: 'phi', elapsedMs: 5, ...extra })

beforeEach(() => {
  mocks.loadTableSchema.mockResolvedValue(account)
  mocks.loadModel.mockResolvedValue(undefined)
  mocks.cancel.mockResolvedValue(undefined)
  Object.defineProperty(window, 'u365', {
    configurable: true,
    value: { ai: { chat: mocks.chat, cancel: mocks.cancel, loadModel: mocks.loadModel } }
  })
})
afterEach(() => vi.resetAllMocks())

const run = (signal = new AbortController().signal) => ({ model: 'phi', signal, onPhase: vi.fn() })

describe('generateFetchXml', () => {
  it('loads the model, sends metadata and returns validated FetchXML', async () => {
    mocks.chat.mockResolvedValue(
      reply('{"columns":["name"],"filter":{"conditions":[{"attribute":"statecode","operator":"eq","value":"Active"}]}}')
    )
    const options = run()
    const result = await generateFetchXml('account', 'active accounts', options)
    expect(mocks.loadModel).toHaveBeenCalledWith('phi')
    expect(result.attempts).toBe(1)
    expect(result.warnings).toEqual([])
    expect(result.xml).toContain('<condition attribute="statecode" operator="eq" value="0"')
    const sent = mocks.chat.mock.calls[0][0]
    expect(sent.temperature).toBe(0.1)
    expect(sent.messages[1].content).toContain('statecode | - | State | choices: 0=Active')
    expect(options.onPhase.mock.calls.map((call) => call[0])).toEqual([
      'loading-model',
      'reading-metadata',
      'generating',
      'checking'
    ])
  })

  it('asks the model to fix problems once and keeps the better answer', async () => {
    mocks.chat
      .mockResolvedValueOnce(reply('{"columns":["nme"]}'))
      .mockResolvedValueOnce(reply('{"columns":["name"]}', { baseUrlChanged: 'http://127.0.0.1:6000/v1' }))
    const result = await generateFetchXml('account', 'names', run())
    expect(result.attempts).toBe(2)
    expect(result.warnings).toEqual([])
    expect(result.baseUrlChanged).toBe('http://127.0.0.1:6000/v1')
    const repair = mocks.chat.mock.calls[1][0].messages
    expect(repair.at(-1).content).toContain('Unknown column "nme"')
  })

  it('keeps the first answer when the correction drops the filters', async () => {
    mocks.chat
      .mockResolvedValueOnce(
        reply('{"columns":["name","bogus"],"filter":{"conditions":[{"attribute":"statecode","operator":"eq","value":0}]}}')
      )
      .mockResolvedValueOnce(reply('{"columns":["name"]}'))
    const result = await generateFetchXml('account', 'active accounts', run())
    expect(result.attempts).toBe(2)
    expect(result.xml).toContain('attribute="statecode"')
    expect(result.warnings).toEqual([expect.stringContaining('bogus')])
  })

  it('returns remaining problems as warnings', async () => {
    mocks.chat.mockResolvedValue(reply('{"columns":["name","bogus"]}'))
    const result = await generateFetchXml('account', 'names', run())
    expect(result.warnings).toEqual([expect.stringContaining('bogus')])
    expect(result.xml).toContain('name="name"')
  })

  it('fails clearly when the model never returns JSON', async () => {
    mocks.chat.mockResolvedValue(reply('Sorry, I cannot do that.'))
    await expect(generateFetchXml('account', 'x', run())).rejects.toThrow(/didn't return a usable query/)
  })

  it('cancels the in-flight request when aborted', async () => {
    const controller = new AbortController()
    mocks.chat.mockImplementation(() => {
      controller.abort()
      return Promise.reject(Object.assign(new Error('The request was cancelled.'), { code: 'ai_cancelled' }))
    })
    await expect(generateFetchXml('account', 'x', run(controller.signal))).rejects.toMatchObject({ code: 'ai_cancelled' })
    expect(mocks.cancel).toHaveBeenCalledWith(mocks.chat.mock.calls[0][0].requestId)
  })
})

describe('explainFetchXml', () => {
  it('sends the query and friendly names', async () => {
    mocks.chat.mockResolvedValue(reply('  Returns active accounts.  '))
    const result = await explainFetchXml('<fetch/>', { account: 'Account' }, run())
    expect(result.text).toBe('Returns active accounts.')
    expect(mocks.chat.mock.calls[0][0].messages[1].content).toContain('account = Account')
  })
})
