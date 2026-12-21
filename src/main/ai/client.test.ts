import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatCompletion, listOpenAiModels, requestJson, serverErrorMessage } from './client'

const base = 'http://127.0.0.1:5273/v1'
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('chatCompletion', () => {
  it('posts an OpenAI-style request and returns the text and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json({
        model: 'Phi-4-mini-instruct-generic-cpu',
        choices: [{ message: { content: 'hello' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 12, completion_tokens: 3 }
      })
    )
    vi.stubGlobal('fetch', fetchMock)
    const result = await chatCompletion({
      baseUrl: base,
      model: 'phi',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 50,
      temperature: 0.1,
      apiKey: 'secret',
      timeoutMs: 1000
    })
    expect(result).toEqual({
      content: 'hello',
      finishReason: 'stop',
      model: 'Phi-4-mini-instruct-generic-cpu',
      usage: { promptTokens: 12, completionTokens: 3 }
    })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${base}/chat/completions`)
    expect(init.redirect).toBe('error')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret')
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'phi', stream: false, max_tokens: 50, temperature: 0.1 })
  })

  it('maps connection refused to a Foundry hint', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))
    )
    await expect(
      chatCompletion({ baseUrl: base, model: 'm', messages: [{ role: 'user', content: 'x' }], timeoutMs: 1000 })
    ).rejects.toMatchObject({ code: 'ai_unreachable', message: expect.stringContaining('foundry server status') })
  })

  it('maps an unknown model to ai_model_not_found', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: { message: 'model nope not found' } }, 404)))
    await expect(
      chatCompletion({ baseUrl: base, model: 'nope', messages: [{ role: 'user', content: 'x' }], timeoutMs: 1000 })
    ).rejects.toMatchObject({ code: 'ai_model_not_found' })
  })

  it('reports other HTTP errors with the server message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: { message: 'out of memory' } }, 500)))
    await expect(
      chatCompletion({ baseUrl: base, model: 'm', messages: [{ role: 'user', content: 'x' }], timeoutMs: 1000 })
    ).rejects.toMatchObject({ code: 'ai_http_error', message: 'The local AI endpoint returned 500: out of memory' })
  })

  it('rejects responses without text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ choices: [] })))
    await expect(
      chatCompletion({ baseUrl: base, model: 'm', messages: [{ role: 'user', content: 'x' }], timeoutMs: 1000 })
    ).rejects.toMatchObject({ code: 'ai_bad_response' })
  })

  it('distinguishes cancel from timeout', async () => {
    const hang = (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      )
    vi.stubGlobal('fetch', vi.fn(hang))
    const controller = new AbortController()
    const pending = chatCompletion({
      baseUrl: base,
      model: 'm',
      messages: [{ role: 'user', content: 'x' }],
      timeoutMs: 60_000,
      signal: controller.signal
    })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'ai_cancelled' })

    await expect(
      chatCompletion({ baseUrl: base, model: 'm', messages: [{ role: 'user', content: 'x' }], timeoutMs: 20 })
    ).rejects.toMatchObject({ code: 'ai_timeout' })
  })
})

describe('requestJson', () => {
  it('rejects non-JSON bodies with a /v1 hint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html></html>')))
    await expect(requestJson(`${base}/models`, { timeoutMs: 1000 })).rejects.toThrow(/\/v1/)
  })
})

describe('listOpenAiModels', () => {
  it('returns model ids', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ data: [{ id: 'llama3.2' }, { id: '' }, {}] })))
    expect(await listOpenAiModels(base, undefined, 1000)).toEqual(['llama3.2'])
  })
})

describe('serverErrorMessage', () => {
  it('reads OpenAI, plain and text error bodies', () => {
    expect(serverErrorMessage('{"error":{"message":"bad"}}')).toBe('bad')
    expect(serverErrorMessage('{"error":"worse"}')).toBe('worse')
    expect(serverErrorMessage('\nplain text\nmore')).toBe('plain text')
  })
})
