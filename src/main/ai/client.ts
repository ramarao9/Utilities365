import type { AiChatMessage } from '@shared/ipc'
import { AppError } from '../errors'

/** Largest response body we accept from a local model server. */
const MAX_RESPONSE_CHARS = 5_000_000

export interface HttpOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  apiKey?: string
  timeoutMs: number
  /** Caller-controlled cancellation (the user pressed Cancel). */
  signal?: AbortSignal
}

/** Shown when nothing answers at the endpoint. */
export function unreachableMessage(url: string): string {
  return `Can't reach the local AI endpoint at ${new URL(url).origin}. Is Foundry Local (or your model server) running? Try "foundry server status".`
}

function firstLine(text: string, max = 300): string {
  const line =
    text
      .split(/\r?\n/)
      .find((item) => item.trim())
      ?.trim() ?? ''
  return line.length > max ? `${line.slice(0, max)}…` : line
}

/** Pulls a human-readable message out of an OpenAI-style or plain error body. */
export function serverErrorMessage(body: string): string {
  try {
    const json = JSON.parse(body) as { error?: { message?: string } | string; message?: string; detail?: string }
    const fromJson = (typeof json.error === 'string' ? json.error : json.error?.message) ?? json.message ?? json.detail
    if (fromJson) return firstLine(fromJson)
  } catch {
    /* not JSON */
  }
  return firstLine(body)
}

/**
 * Calls a loopback HTTP endpoint and returns the response text. Redirects are refused so a local
 * server can't bounce the request (and its data) somewhere else.
 */
export async function requestText(url: string, options: HttpOptions): Promise<string> {
  const timeout = AbortSignal.timeout(options.timeoutMs)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.apiKey) headers['Authorization'] = `Bearer ${options.apiKey}`

  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      redirect: 'error',
      signal
    })
  } catch (err) {
    throw mapFetchError(err, url, options, timeout)
  }

  let text: string
  try {
    text = await response.text()
  } catch (err) {
    throw mapFetchError(err, url, options, timeout)
  }
  if (text.length > MAX_RESPONSE_CHARS) {
    throw new AppError('ai_bad_response', 'The local AI endpoint returned an unexpectedly large response.')
  }
  if (!response.ok) {
    const detail = serverErrorMessage(text)
    throw new AppError(
      response.status === 401 || response.status === 403 ? 'ai_unauthorized' : 'ai_http_error',
      `The local AI endpoint returned ${response.status}${detail ? `: ${detail}` : '.'}`
    )
  }
  return text
}

export async function requestJson<T>(url: string, options: HttpOptions): Promise<T> {
  const text = await requestText(url, options)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new AppError('ai_bad_response', 'The local AI endpoint did not return JSON. Check the endpoint URL ends in /v1.')
  }
}

function mapFetchError(err: unknown, url: string, options: HttpOptions, timeout: AbortSignal): AppError {
  if (err instanceof AppError) return err
  if (options.signal?.aborted) return new AppError('ai_cancelled', 'The request was cancelled.')
  if (timeout.aborted) {
    return new AppError(
      'ai_timeout',
      `The local model didn't answer within ${Math.round(options.timeoutMs / 1000)} seconds. The first request after loading a model can be slow; try again or raise the timeout in Settings.`
    )
  }
  const cause = (err as { cause?: { code?: string } })?.cause
  const code = cause?.code ?? (err as { code?: string })?.code
  if (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENOTFOUND' ||
    code === 'UND_ERR_SOCKET'
  ) {
    return new AppError('ai_unreachable', unreachableMessage(url))
  }
  if (err instanceof TypeError && /redirect/i.test(String((err as { cause?: unknown }).cause ?? err.message))) {
    return new AppError('ai_http_error', 'The local AI endpoint tried to redirect the request, which is not allowed.')
  }
  return new AppError('ai_unreachable', unreachableMessage(url))
}

interface ChatCompletionResponse {
  model?: string
  choices?: { message?: { content?: string | null }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

export interface ChatCallOptions {
  baseUrl: string
  model: string
  messages: AiChatMessage[]
  maxTokens?: number
  temperature?: number
  apiKey?: string
  timeoutMs: number
  signal?: AbortSignal
}

export interface ChatCallResult {
  content: string
  finishReason: string
  model: string
  usage?: { promptTokens: number; completionTokens: number }
}

/** OpenAI-compatible, non-streaming chat completion. */
export async function chatCompletion(options: ChatCallOptions): Promise<ChatCallResult> {
  const url = `${options.baseUrl}/chat/completions`
  let json: ChatCompletionResponse
  try {
    json = await requestJson<ChatCompletionResponse>(url, {
      method: 'POST',
      apiKey: options.apiKey,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      body: {
        model: options.model,
        messages: options.messages,
        stream: false,
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {})
      }
    })
  } catch (err) {
    if (
      err instanceof AppError &&
      err.code === 'ai_http_error' &&
      /\b(404|400)\b/.test(err.message) &&
      /model/i.test(err.message)
    ) {
      throw new AppError(
        'ai_model_not_found',
        `The model "${options.model}" isn't available at this endpoint. Pick a model in Settings (Test connection lists them).`
      )
    }
    throw err
  }
  const choice = json.choices?.[0]
  const content = choice?.message?.content
  if (typeof content !== 'string') {
    throw new AppError('ai_bad_response', 'The local AI endpoint returned a response without any text.')
  }
  return {
    content,
    finishReason: choice?.finish_reason ?? 'unknown',
    model: json.model ?? options.model,
    usage:
      json.usage && typeof json.usage.prompt_tokens === 'number'
        ? { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens ?? 0 }
        : undefined
  }
}

/** Models listed by a generic OpenAI-compatible server (`GET /v1/models`). */
export async function listOpenAiModels(baseUrl: string, apiKey: string | undefined, timeoutMs: number): Promise<string[]> {
  const json = await requestJson<{ data?: { id?: string }[] }>(`${baseUrl}/models`, { apiKey, timeoutMs })
  if (!Array.isArray(json.data)) {
    throw new AppError('ai_bad_response', 'The endpoint did not return an OpenAI-style model list. Check the URL ends in /v1.')
  }
  return json.data.map((item) => item.id).filter((id): id is string => typeof id === 'string' && id.length > 0)
}
