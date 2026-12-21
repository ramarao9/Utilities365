import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, ChevronRight, Copy, FileQuestion, Sparkles, X } from 'lucide-react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { inputClass } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { isDesktop } from '@/lib/platform'
import { aiReady, useAiSettings } from '@/store/aiSettings'
import {
  explainFetchXml,
  generateFetchXml,
  isCancelled,
  type AssistPhase,
  type ExplainResult,
  type GenerateResult
} from './assistant'

type Outcome = { kind: 'generated'; result: GenerateResult } | { kind: 'explained'; result: ExplainResult } | null

const collapsedKey = 'u365.queryStudio.aiCollapsed'

function phaseText(phase: AssistPhase, model: string) {
  switch (phase) {
    case 'loading-model':
      return 'Preparing the model…'
    case 'reading-metadata':
      return 'Reading table metadata…'
    case 'generating':
      return `Generating with ${model}…`
    case 'checking':
      return 'Checking the query against metadata…'
    case 'fixing':
      return 'Asking the model to fix a few problems…'
    case 'explaining':
      return `Explaining with ${model}…`
  }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

export interface AiAssistPanelProps {
  /** Logical name of the query's base table; generation targets this table. */
  table: string | undefined
  tableLabel: string
  /** Current FetchXML, for Explain. */
  xml: string
  /** Logical name → display name for tables and columns in the query, for Explain. */
  labels: Record<string, string>
  /** A query run or export is in progress. */
  disabled: boolean
  onApply(xml: string): void
}

export function AiAssistPanel({ table, tableLabel, xml, labels, disabled, onApply }: AiAssistPanelProps) {
  const { settings, load, patch } = useAiSettings()
  const [collapsed, setCollapsedState] = useState(() => {
    try {
      return localStorage.getItem(collapsedKey) === 'true'
    } catch {
      return false
    }
  })
  const [request, setRequest] = useState('')
  const [phase, setPhase] = useState<AssistPhase | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [outcome, setOutcome] = useState<Outcome>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const controller = useRef<AbortController | null>(null)

  useEffect(() => {
    if (isDesktop && !settings) void load()
  }, [settings, load])

  useEffect(() => () => controller.current?.abort(), [])

  useEffect(() => {
    if (startedAt === null) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [startedAt])
  const elapsed = startedAt === null ? 0 : Math.max(0, now - startedAt)

  if (!isDesktop) return null

  const setCollapsed = (value: boolean) => {
    setCollapsedState(value)
    try {
      localStorage.setItem(collapsedKey, String(value))
    } catch {
      /* Preference is a convenience only. */
    }
  }

  if (!aiReady(settings)) {
    return (
      <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <Sparkles aria-hidden className="size-3.5" />
        <span>Generate and explain queries with a model on this computer.</span>
        <Link to="/settings" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
          Set up Local AI
        </Link>
      </div>
    )
  }

  const running = phase !== null
  const model = settings.model

  const start = async <T,>(work: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setError('')
    setNotice('')
    setOutcome(null)
    setPhase('loading-model')
    const startTime = Date.now()
    setStartedAt(startTime)
    setNow(startTime)
    try {
      const result = await work(current.signal)
      if (current.signal.aborted) return
      done(result)
      const moved = (result as { baseUrlChanged?: string }).baseUrlChanged
      if (moved) {
        patch({ baseUrl: moved })
        setNotice(`Foundry Local moved to ${new URL(moved).host}; Settings were updated.`)
      }
    } catch (err) {
      if (isCancelled(err) || current.signal.aborted) setNotice('Cancelled.')
      else setError(err instanceof Error ? err.message : 'Local AI request failed.')
    } finally {
      if (controller.current === current) {
        controller.current = null
        setPhase(null)
        setStartedAt(null)
      }
    }
  }

  const generate = () => {
    if (!table || !request.trim()) return
    void start(
      (signal) => generateFetchXml(table, request, { model, signal, onPhase: setPhase }),
      (result) => setOutcome({ kind: 'generated', result })
    )
  }

  const explain = () => {
    void start(
      (signal) => explainFetchXml(xml, labels, { model, signal, onPhase: setPhase }),
      (result) => setOutcome({ kind: 'explained', result })
    )
  }

  const cancel = () => {
    controller.current?.abort()
  }

  const apply = (generated: GenerateResult) => {
    onApply(generated.xml)
    setOutcome(null)
    setRequest('')
  }

  return (
    <section
      aria-label="Local AI"
      className="shrink-0 rounded-xl bg-white ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
    >
      <div className="flex items-center gap-2 px-4 py-2.5">
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
        >
          {collapsed ? <ChevronRight aria-hidden className="size-4" /> : <ChevronDown aria-hidden className="size-4" />}
          <Sparkles aria-hidden className="size-4 text-brand-600 dark:text-brand-400" />
          Local AI
        </button>
        <span
          title={`Model: ${model}`}
          className="max-w-[16rem] truncate rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >
          {model}
        </span>
        {running && collapsed && <Spinner className="size-3.5" />}
        <Link to="/settings" className="ml-auto text-xs text-slate-500 hover:underline dark:text-slate-400">
          Settings
        </Link>
      </div>

      {!collapsed && (
        <div className="space-y-3 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex flex-col gap-2 md:flex-row md:items-start">
            <label htmlFor="ai-request" className="sr-only">
              Describe the query
            </label>
            <textarea
              id="ai-request"
              rows={2}
              value={request}
              disabled={running}
              spellCheck
              placeholder={
                table
                  ? `Describe the ${tableLabel || table} rows you want, e.g. "active ones created this year, newest first, top 50"`
                  : 'Pick a table first.'
              }
              onChange={(event) => setRequest(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault()
                  generate()
                }
              }}
              className={cn(inputClass, 'min-h-[2.75rem] resize-y md:flex-1')}
            />
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button
                icon={<Sparkles aria-hidden className="size-4" />}
                disabled={running || disabled || !table || !request.trim()}
                onClick={generate}
                title="Generate FetchXML (Ctrl/Cmd + Enter)"
              >
                Generate
              </Button>
              <Button
                variant="secondary"
                icon={<FileQuestion aria-hidden className="size-4" />}
                disabled={running || disabled || !xml.trim()}
                onClick={explain}
              >
                Explain query
              </Button>
              {running && (
                <Button variant="ghost" onClick={cancel}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Builds a query for <span className="font-medium">{tableLabel || table || 'the selected table'}</span>. Pick a
            different table first to change it. You review the result before it replaces your query.
          </p>

          {running && phase && (
            <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
              <Spinner className="size-4" />
              <span>{phaseText(phase, model)}</span>
              <span className="tabular-nums text-slate-400">{seconds(elapsed)}</span>
            </div>
          )}

          {error && (
            <Alert tone="error" onDismiss={() => setError('')}>
              {error}
              {/settings|endpoint|reach|model/i.test(error) && (
                <>
                  {' '}
                  <Link to="/settings" className="font-medium underline">
                    Open Settings
                  </Link>
                </>
              )}
            </Alert>
          )}
          {notice && (
            <Alert tone="info" onDismiss={() => setNotice('')}>
              {notice}
            </Alert>
          )}

          {outcome?.kind === 'generated' && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-slate-950/40 dark:ring-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium">Generated query</h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {seconds(outcome.result.elapsedMs)}
                  {outcome.result.attempts > 1 ? ' · corrected once' : ''}
                </span>
                <div className="ml-auto flex gap-2">
                  <Button size="sm" disabled={disabled} onClick={() => apply(outcome.result)}>
                    Apply to query
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Copy aria-hidden className="size-3.5" />}
                    onClick={() => void window.u365.clipboard.writeText(outcome.result.xml)}
                  >
                    Copy
                  </Button>
                  <Button size="sm" variant="ghost" aria-label="Discard generated query" onClick={() => setOutcome(null)}>
                    <X aria-hidden className="size-4" />
                  </Button>
                </div>
              </div>
              {outcome.result.warnings.length > 0 && (
                <Alert tone="info" title="Some parts of the request were left out">
                  <ul className="list-disc space-y-0.5 pl-4">
                    {outcome.result.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              <pre
                aria-label="Generated FetchXML"
                className="max-h-56 overflow-auto rounded-md bg-white p-3 font-mono text-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
              >
                {outcome.result.xml}
              </pre>
            </div>
          )}

          {outcome?.kind === 'explained' && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-slate-950/40 dark:ring-slate-800">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-medium">About this query</h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">{seconds(outcome.result.elapsedMs)}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  aria-label="Dismiss explanation"
                  onClick={() => setOutcome(null)}
                >
                  <X aria-hidden className="size-4" />
                </Button>
              </div>
              <div className="max-h-56 overflow-auto text-sm whitespace-pre-wrap text-slate-700 dark:text-slate-200">
                {outcome.result.text}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Written by a local model; check it against the query.</p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
