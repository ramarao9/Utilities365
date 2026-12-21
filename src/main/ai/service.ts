import type { AiChatRequest, AiChatResult, AiDetectResult, AiTestRequest, AiTestResult } from '@shared/ipc'
import { AppError } from '../errors'
import { chatCompletion, listOpenAiModels } from './client'
import { normalizeAiBaseUrl, originOf } from './endpoint'
import { detectFoundry, isFoundryModelLoaded, listFoundryModels, loadFoundryModel, probeFoundry, startFoundry } from './foundry'
import { getAiApiKey, getAiSettings, updateAiEndpoint } from './settings'

const TEST_TIMEOUT_MS = 10_000

/** In-flight chat requests, so the renderer can cancel them. */
const inflight = new Map<string, AbortController>()

/** Lists models at an endpoint and works out whether it is Foundry Local. */
export async function testEndpoint(request: AiTestRequest): Promise<AiTestResult> {
  const baseUrl = normalizeAiBaseUrl(request.baseUrl)
  const origin = originOf(baseUrl)
  const apiKey = request.apiKey || getAiApiKey()
  const started = Date.now()
  try {
    const isFoundry = await probeFoundry(origin)
    const models = isFoundry
      ? await listFoundryModels(origin, TEST_TIMEOUT_MS)
      : (await listOpenAiModels(baseUrl, apiKey, TEST_TIMEOUT_MS)).map((id) => ({ id }))
    if (baseUrl === getAiSettings().baseUrl) updateAiEndpoint({ isFoundry })
    return { provider: isFoundry ? 'foundry-local' : 'openai-compatible', baseUrl, models, latencyMs: Date.now() - started }
  } catch (err) {
    if (err instanceof AppError && err.code === 'ai_unreachable') {
      const found = await detectFoundry().catch(() => null)
      if (found?.running && found.baseUrl && found.baseUrl !== baseUrl) {
        throw new AppError(
          'ai_unreachable',
          `Nothing answered at ${origin}, but Foundry Local is running at ${originOf(found.baseUrl)}. Use "Detect Foundry Local" to switch to it.`
        )
      }
    }
    throw err
  }
}

export function detect(): Promise<AiDetectResult> {
  return detectFoundry()
}

export function start(): Promise<AiDetectResult> {
  return startFoundry()
}

/** Loads the model when the saved endpoint is Foundry Local and it isn't in memory yet. */
export async function ensureModelLoaded(model: string): Promise<void> {
  const settings = getAiSettings()
  if (!settings.isFoundry) return
  const origin = originOf(settings.baseUrl)
  if (await isFoundryModelLoaded(origin, model).catch(() => false)) return
  await loadFoundryModel(origin, model)
}

function requireConfigured() {
  const settings = getAiSettings()
  if (!settings.enabled || !settings.model) {
    throw new AppError('ai_not_configured', 'Local AI is not set up. Choose an endpoint and model in Settings.')
  }
  return settings
}

export async function chat(request: AiChatRequest): Promise<AiChatResult> {
  const settings = requireConfigured()
  const controller = new AbortController()
  inflight.get(request.requestId)?.abort()
  inflight.set(request.requestId, controller)
  const started = Date.now()
  const call = (baseUrl: string) =>
    chatCompletion({
      baseUrl,
      model: settings.model,
      messages: request.messages,
      maxTokens: request.maxTokens,
      temperature: request.temperature,
      apiKey: getAiApiKey(),
      timeoutMs: settings.requestTimeoutSec * 1000,
      signal: controller.signal
    })
  try {
    try {
      const result = await call(settings.baseUrl)
      return { ...result, elapsedMs: Date.now() - started }
    } catch (err) {
      // Foundry Local picks a new port when its service restarts; find it and try once more.
      if (!(err instanceof AppError) || err.code !== 'ai_unreachable' || !settings.isFoundry) throw err
      const found = await detectFoundry().catch(() => null)
      if (!found?.running || !found.baseUrl || found.baseUrl === settings.baseUrl) throw err
      updateAiEndpoint({ baseUrl: found.baseUrl, isFoundry: true })
      const result = await call(found.baseUrl)
      return { ...result, elapsedMs: Date.now() - started, baseUrlChanged: found.baseUrl }
    }
  } finally {
    if (inflight.get(request.requestId) === controller) inflight.delete(request.requestId)
  }
}

export function cancel(requestId: string): void {
  inflight.get(requestId)?.abort()
  inflight.delete(requestId)
}
