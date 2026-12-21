import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiSettings } from '@shared/ipc'
import { AppError } from '../errors'

const mocks = vi.hoisted(() => ({
  settings: {} as AiSettings,
  updateAiEndpoint: vi.fn(),
  chatCompletion: vi.fn(),
  detectFoundry: vi.fn(),
  probeFoundry: vi.fn(),
  listFoundryModels: vi.fn(),
  listOpenAiModels: vi.fn(),
  isFoundryModelLoaded: vi.fn(),
  loadFoundryModel: vi.fn()
}))

vi.mock('./settings', () => ({
  getAiSettings: () => mocks.settings,
  getAiApiKey: () => undefined,
  updateAiEndpoint: mocks.updateAiEndpoint
}))
vi.mock('./client', () => ({ chatCompletion: mocks.chatCompletion, listOpenAiModels: mocks.listOpenAiModels }))
vi.mock('./foundry', () => ({
  detectFoundry: mocks.detectFoundry,
  startFoundry: vi.fn(),
  probeFoundry: mocks.probeFoundry,
  listFoundryModels: mocks.listFoundryModels,
  isFoundryModelLoaded: mocks.isFoundryModelLoaded,
  loadFoundryModel: mocks.loadFoundryModel
}))

import { cancel, chat, ensureModelLoaded, testEndpoint } from './service'

const request = { requestId: crypto.randomUUID(), messages: [{ role: 'user' as const, content: 'hi' }] }
const ok = { content: 'x', finishReason: 'stop', model: 'phi' }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.settings = {
    enabled: true,
    baseUrl: 'http://127.0.0.1:5273/v1',
    model: 'phi',
    requestTimeoutSec: 60,
    hasApiKey: false,
    isFoundry: true
  }
})

describe('chat', () => {
  it('refuses when Local AI is not configured', async () => {
    mocks.settings = { ...mocks.settings, model: '' }
    await expect(chat(request)).rejects.toMatchObject({ code: 'ai_not_configured' })
  })

  it('follows Foundry Local to its new port and saves it', async () => {
    mocks.chatCompletion.mockRejectedValueOnce(new AppError('ai_unreachable', 'down')).mockResolvedValueOnce(ok)
    mocks.detectFoundry.mockResolvedValue({ installed: true, running: true, baseUrl: 'http://127.0.0.1:61000/v1', message: '' })
    const result = await chat(request)
    expect(result.baseUrlChanged).toBe('http://127.0.0.1:61000/v1')
    expect(mocks.updateAiEndpoint).toHaveBeenCalledWith({ baseUrl: 'http://127.0.0.1:61000/v1', isFoundry: true })
    expect(mocks.chatCompletion.mock.calls[1][0].baseUrl).toBe('http://127.0.0.1:61000/v1')
  })

  it('does not retry for non-Foundry endpoints', async () => {
    mocks.settings = { ...mocks.settings, isFoundry: false }
    mocks.chatCompletion.mockRejectedValue(new AppError('ai_unreachable', 'down'))
    await expect(chat(request)).rejects.toMatchObject({ code: 'ai_unreachable' })
    expect(mocks.detectFoundry).not.toHaveBeenCalled()
  })

  it('cancels an in-flight request by id', async () => {
    mocks.chatCompletion.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new AppError('ai_cancelled', 'cancelled')))
        )
    )
    const pending = chat(request)
    cancel(request.requestId)
    await expect(pending).rejects.toMatchObject({ code: 'ai_cancelled' })
  })
})

describe('testEndpoint', () => {
  it('labels Foundry Local and records it for the saved endpoint', async () => {
    mocks.probeFoundry.mockResolvedValue(true)
    mocks.listFoundryModels.mockResolvedValue([{ id: 'phi', loaded: true }])
    const result = await testEndpoint({ baseUrl: 'http://127.0.0.1:5273' })
    expect(result).toMatchObject({ provider: 'foundry-local', baseUrl: 'http://127.0.0.1:5273/v1', models: [{ id: 'phi' }] })
    expect(mocks.updateAiEndpoint).toHaveBeenCalledWith({ isFoundry: true })
  })

  it('uses /v1/models for other servers', async () => {
    mocks.probeFoundry.mockResolvedValue(false)
    mocks.listOpenAiModels.mockResolvedValue(['llama3.2'])
    const result = await testEndpoint({ baseUrl: 'http://localhost:11434/v1' })
    expect(result).toMatchObject({ provider: 'openai-compatible', models: [{ id: 'llama3.2' }] })
  })

  it('points at Foundry Local when it runs on a different port', async () => {
    mocks.probeFoundry.mockResolvedValue(false)
    mocks.listOpenAiModels.mockRejectedValue(new AppError('ai_unreachable', 'down'))
    mocks.detectFoundry.mockResolvedValue({ installed: true, running: true, baseUrl: 'http://127.0.0.1:61000/v1', message: '' })
    await expect(testEndpoint({ baseUrl: 'http://127.0.0.1:5273/v1' })).rejects.toThrow(/127\.0\.0\.1:61000/)
  })

  it('rejects remote endpoints before any request', async () => {
    await expect(testEndpoint({ baseUrl: 'http://10.1.1.1:5273/v1' })).rejects.toMatchObject({ code: 'invalid_ai_url' })
    expect(mocks.probeFoundry).not.toHaveBeenCalled()
  })
})

describe('ensureModelLoaded', () => {
  it('loads a Foundry model that is not in memory', async () => {
    mocks.isFoundryModelLoaded.mockResolvedValue(false)
    await ensureModelLoaded('phi')
    expect(mocks.loadFoundryModel).toHaveBeenCalledWith('http://127.0.0.1:5273', 'phi')
  })

  it('skips non-Foundry endpoints and loaded models', async () => {
    mocks.isFoundryModelLoaded.mockResolvedValue(true)
    await ensureModelLoaded('phi')
    mocks.settings = { ...mocks.settings, isFoundry: false }
    await ensureModelLoaded('phi')
    expect(mocks.loadFoundryModel).not.toHaveBeenCalled()
  })
})
