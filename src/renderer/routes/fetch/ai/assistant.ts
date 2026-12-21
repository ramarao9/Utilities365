import type { AiChatMessage, AiChatResult } from '@shared/ipc'
import { explainMessages, extractJson, generateMessages, repairMessages } from './prompts'
import { parseQuerySpec, type QuerySpec } from './querySpec'
import { buildPromptContext, loadTableSchema, type TableSchema } from './schemaContext'
import { specToFetchXml } from './specToFetchXml'

export type AssistPhase = 'loading-model' | 'reading-metadata' | 'generating' | 'checking' | 'fixing' | 'explaining'

export type AssistRun = {
  model: string
  /** Called as work progresses so the UI can show what's happening. */
  onPhase?: (phase: AssistPhase) => void
  signal: AbortSignal
}

export type RunStats = {
  elapsedMs: number
  attempts: number
  /** Set when Foundry Local had moved to a new port and the saved endpoint was updated. */
  baseUrlChanged?: string
}

export type GenerateResult = RunStats & {
  xml: string
  /** Parts of the request that couldn't be applied and were left out. */
  warnings: string[]
}

export type ExplainResult = RunStats & { text: string }

class Cancelled extends Error {
  constructor() {
    super('Cancelled.')
    this.name = 'AbortError'
  }
}

export const isCancelled = (err: unknown) =>
  (err instanceof Error && err.name === 'AbortError') || (err as { code?: string })?.code === 'ai_cancelled'

function checkCancelled(signal: AbortSignal) {
  if (signal.aborted) throw new Cancelled()
}

/** Sends one chat request that the signal can cancel. */
async function chat(
  messages: AiChatMessage[],
  maxTokens: number,
  temperature: number,
  signal: AbortSignal
): Promise<AiChatResult> {
  checkCancelled(signal)
  const requestId = crypto.randomUUID()
  const onAbort = () => void window.u365.ai.cancel(requestId).catch(() => undefined)
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await window.u365.ai.chat({ requestId, messages, maxTokens, temperature })
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

async function prepareModel(run: AssistRun) {
  run.onPhase?.('loading-model')
  await window.u365.ai.loadModel(run.model)
  checkCancelled(run.signal)
}

/** Reads the model's reply as a spec and builds FetchXML; returns problems for a repair turn. */
async function interpret(
  reply: AiChatResult,
  base: TableSchema,
  related: Record<string, TableSchema>
): Promise<{ xml?: string; problems: string[] }> {
  let json: unknown
  try {
    json = extractJson(reply.content)
  } catch (err) {
    const truncated = reply.finishReason === 'length' ? ' The answer was cut off; keep it shorter.' : ''
    return { problems: [`${err instanceof Error ? err.message : 'Invalid JSON.'}${truncated}`] }
  }
  const parsed = parseQuerySpec(json)
  if ('error' in parsed) return { problems: [parsed.error] }
  await loadLinkedSchemas(parsed.spec, base, related)
  const built = specToFetchXml(parsed.spec, base, related)
  return { xml: built.xml, problems: built.errors }
}

/** How much of the request an attempt captured: conditions, joins and sorts count; each problem costs a little. */
export function attemptScore(attempt: { xml?: string; problems: string[] }): number {
  if (!attempt.xml) return -Infinity
  const content = (attempt.xml.match(/<(condition|link-entity|order)\b/g) ?? []).length
  return content * 2 - attempt.problems.length
}

/** Makes sure every table the spec joins to has its columns loaded. */
async function loadLinkedSchemas(spec: QuerySpec, base: TableSchema, related: Record<string, TableSchema>) {
  await Promise.all(
    spec.links.map(async (link) => {
      const key = link.lookup.trim().toLowerCase()
      if (related[key]) return
      const lookup = base.lookups.find((item) => item.attribute.toLowerCase() === key)
      if (!lookup) return
      try {
        related[key] = await loadTableSchema(lookup.table)
      } catch {
        /* reported as a skipped join */
      }
    })
  )
}

/** Natural language → validated FetchXML for `table`. Never runs the query. */
export async function generateFetchXml(table: string, request: string, run: AssistRun): Promise<GenerateResult> {
  const started = Date.now()
  await prepareModel(run)

  run.onPhase?.('reading-metadata')
  let base: TableSchema
  let context: Awaited<ReturnType<typeof buildPromptContext>>
  try {
    base = await loadTableSchema(table)
    context = await buildPromptContext(base, request)
  } catch (err) {
    throw new Error(
      `Couldn't read the ${table} table's metadata from Dataverse: ${err instanceof Error ? err.message : 'unknown error'}`,
      { cause: err }
    )
  }
  const related: Record<string, TableSchema> = Object.fromEntries(
    Object.entries(context.related).map(([key, value]) => [key.toLowerCase(), value])
  )
  checkCancelled(run.signal)

  run.onPhase?.('generating')
  const messages = generateMessages(context.text, request)
  let reply = await chat(messages, 900, 0.1, run.signal)
  let baseUrlChanged = reply.baseUrlChanged

  run.onPhase?.('checking')
  let result = await interpret(reply, base, related)
  let attempts = 1
  if (result.problems.length) {
    run.onPhase?.('fixing')
    reply = await chat(repairMessages(messages, reply.content, result.problems), 900, 0.1, run.signal)
    baseUrlChanged ??= reply.baseUrlChanged
    attempts = 2
    run.onPhase?.('checking')
    const second = await interpret(reply, base, related)
    // A "fixed" answer sometimes drops the filters it couldn't fix; keep the attempt that kept the most.
    if (second.xml && (!result.xml || attemptScore(second) >= attemptScore(result))) result = second
  }
  if (!result.xml) {
    throw new Error(
      `The model didn't return a usable query (${result.problems[0] ?? 'unknown problem'}). Try rephrasing, or choose a larger model in Settings.`
    )
  }
  return { xml: result.xml, warnings: result.problems, attempts, elapsedMs: Date.now() - started, baseUrlChanged }
}

/** Plain-English summary of a query. `labels` maps logical names to display names. */
export async function explainFetchXml(xml: string, labels: Record<string, string>, run: AssistRun): Promise<ExplainResult> {
  const started = Date.now()
  await prepareModel(run)
  run.onPhase?.('explaining')
  const labelText = Object.entries(labels)
    .slice(0, 150)
    .map(([name, label]) => `${name} = ${label}`)
    .join('\n')
  const reply = await chat(explainMessages(xml, labelText), 600, 0.2, run.signal)
  const text = reply.content.trim()
  if (!text) throw new Error('The model returned an empty explanation. Try again.')
  return { text, attempts: 1, elapsedMs: Date.now() - started, baseUrlChanged: reply.baseUrlChanged }
}
