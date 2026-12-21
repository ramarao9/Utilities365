import { z } from 'zod'
import type { AiChatRequest, AiSettingsInput, AiTestRequest, SignInRequest } from '@shared/ipc'
import { AppError } from './errors'

/** Host suffixes of Dataverse / Dynamics 365 environments across Microsoft clouds. */
const DATAVERSE_HOST_SUFFIXES = [
  '.dynamics.com',
  '.dynamics.cn',
  '.microsoftdynamics.us',
  '.microsoftdynamics.de',
  '.appsplatform.us'
]

/** Entra ID sign-in hosts across Microsoft clouds. */
export const AUTHORITY_HOSTS = [
  'login.microsoftonline.com',
  'login.microsoftonline.us',
  'login.chinacloudapi.cn',
  'login.partner.microsoftonline.cn'
]

export function isDataverseHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return DATAVERSE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
}

/** Returns the org's origin (e.g. https://contoso.crm.dynamics.com) or throws. */
export function normalizeOrgUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new AppError('invalid_org_url', 'The Org URL is not a valid URL.')
  }
  if (url.protocol !== 'https:') {
    throw new AppError('invalid_org_url', 'The Org URL must start with https://.')
  }
  if (!isDataverseHost(url.hostname)) {
    throw new AppError('invalid_org_url', 'The Org URL must be a Dynamics 365 / Dataverse environment URL.')
  }
  return url.origin
}

const guid = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'must be a GUID')

const tenant = z
  .string()
  .trim()
  .regex(/^([0-9a-f-]{36}|[a-z0-9.-]+\.[a-z]{2,})$/i, 'must be a tenant id or domain')

const newConnectionSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(100),
    orgUrl: z.string().trim().min(1).max(500),
    authType: z.enum(['interactive', 'clientCredentials']),
    appId: guid,
    tenant: tenant.optional().or(z.literal('').transform(() => undefined)),
    clientSecret: z.string().max(1000).optional(),
    remember: z.boolean()
  })
  .strict()

const signInSchema = z.union([
  z.object({ connectionId: z.string().uuid() }).strict(),
  z.object({ connection: newConnectionSchema }).strict()
])

export function parseSignInRequest(input: unknown): SignInRequest {
  const parsed = signInSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = issue?.path.filter((p) => p !== 'connection').join('.') || 'request'
    throw new AppError('invalid_input', `Invalid ${field}: ${issue?.message ?? 'invalid value'}.`)
  }
  return parsed.data as SignInRequest
}

export function parseId(input: unknown): string {
  const parsed = z.string().uuid().safeParse(input)
  if (!parsed.success) throw new AppError('invalid_input', 'Invalid connection id.')
  return parsed.data
}

export function parseText(input: unknown, max = 1_000_000): string {
  if (typeof input !== 'string' || input.length > max) {
    throw new AppError('invalid_input', 'Invalid text.')
  }
  return input
}

function parseWith<T>(schema: z.ZodType<T>, input: unknown, what: string): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = issue?.path.join('.') || what
    throw new AppError('invalid_input', `Invalid ${field}: ${issue?.message ?? 'invalid value'}.`)
  }
  return parsed.data
}

const aiSettingsSchema = z
  .object({
    enabled: z.boolean(),
    baseUrl: z.string().trim().min(1).max(500),
    model: z.string().trim().max(200),
    requestTimeoutSec: z.number().int().min(10).max(1800),
    apiKey: z.string().max(1000).optional(),
    clearApiKey: z.boolean().optional()
  })
  .strict()

export function parseAiSettingsInput(input: unknown): AiSettingsInput {
  return parseWith(aiSettingsSchema, input, 'settings')
}

export function parseAiTestRequest(input: unknown): AiTestRequest {
  return parseWith(
    z.object({ baseUrl: z.string().trim().min(1).max(500), apiKey: z.string().max(1000).optional() }).strict(),
    input,
    'request'
  )
}

/** Total prompt size accepted from the renderer (characters across all messages). */
export const MAX_AI_PROMPT_CHARS = 200_000

const aiChatSchema = z
  .object({
    requestId: z.string().uuid(),
    messages: z
      .array(z.object({ role: z.enum(['system', 'user', 'assistant']), content: z.string().max(MAX_AI_PROMPT_CHARS) }).strict())
      .min(1)
      .max(20)
      .refine((messages) => messages.reduce((sum, m) => sum + m.content.length, 0) <= MAX_AI_PROMPT_CHARS, {
        message: 'the prompt is too long'
      }),
    maxTokens: z.number().int().min(1).max(32_000).optional(),
    temperature: z.number().min(0).max(2).optional()
  })
  .strict()

export function parseAiChatRequest(input: unknown): AiChatRequest {
  return parseWith(aiChatSchema, input, 'request')
}

export function parseRequestId(input: unknown): string {
  return parseWith(z.string().uuid(), input, 'request id')
}

export function parseModelName(input: unknown): string {
  return parseWith(z.string().trim().min(1).max(200), input, 'model')
}

/** Only https links to Dataverse / Power Platform / Microsoft hosts may be opened externally. */
export function parseExternalUrl(input: unknown): string {
  const raw = parseText(input, 8_000)
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new AppError('invalid_url', 'Invalid URL.')
  }
  const host = url.hostname.toLowerCase()
  const allowed =
    url.protocol === 'https:' &&
    (isDataverseHost(host) || host.endsWith('.powerapps.com') || host.endsWith('.microsoft.com') || host === 'github.com')
  if (!allowed) throw new AppError('invalid_url', 'That link is not allowed to be opened.')
  return url.toString()
}
