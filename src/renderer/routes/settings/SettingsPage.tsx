import { useEffect, useState, type ReactNode } from 'react'
import { Bot, Cpu, PlugZap, Search } from 'lucide-react'
import type { AiDetectResult, AiSettings, AiSettingsInput, AiTestResult } from '@shared/ipc'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Checkbox, Field, Select, TextInput } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { isDesktop } from '@/lib/platform'
import { useAiSettings } from '@/store/aiSettings'

type Busy = '' | 'detect' | 'start' | 'test' | 'save' | 'load'
type Notice = { tone: 'error' | 'success' | 'info'; text: string } | null

const message = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback)

export function SettingsPage() {
  const { settings, load, error: loadError } = useAiSettings()

  useEffect(() => {
    void load()
  }, [load])

  if (!isDesktop) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Local AI is available in the desktop app only.</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 lg:p-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Preferences for this device.</p>
      </header>

      <section
        aria-labelledby="local-ai-heading"
        className="space-y-5 rounded-xl bg-white p-5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
      >
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100">
            <Bot aria-hidden className="size-5" />
          </span>
          <div>
            <h2 id="local-ai-heading" className="font-semibold">
              Local AI
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Generate and explain FetchXML with a model running on this computer, such as Foundry Local. No cloud service or API
              costs.
            </p>
          </div>
        </div>

        {!settings && !loadError && <Spinner label="Loading settings…" />}
        {loadError && <Alert tone="error">{loadError}</Alert>}
        {settings && <LocalAiForm initial={settings} />}
      </section>

      <FoundryHelp />
    </div>
  )
}

/** The Local AI form, initialized once from the saved settings. */
function LocalAiForm({ initial }: { initial: AiSettings }) {
  const save = useAiSettings((state) => state.save)
  const settings = useAiSettings((state) => state.settings) ?? initial
  const [enabled, setEnabled] = useState(initial.enabled)
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl)
  const [model, setModel] = useState(initial.model)
  const [timeoutSec, setTimeoutSec] = useState(String(initial.requestTimeoutSec))
  const [apiKey, setApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [busy, setBusy] = useState<Busy>('')
  const [notice, setNotice] = useState<Notice>(null)
  const [detected, setDetected] = useState<AiDetectResult | null>(null)
  const [tested, setTested] = useState<AiTestResult | null>(null)

  const timeoutValue = Number(timeoutSec)
  const timeoutError =
    !Number.isInteger(timeoutValue) || timeoutValue < 10 || timeoutValue > 1800 ? 'Enter a whole number from 10 to 1800.' : ''
  const testedHere = tested && tested.baseUrl === normalizedGuess(baseUrl) ? tested : null
  const modelInfo = testedHere?.models.find((item) => item.id === model)
  const isFoundry = testedHere ? testedHere.provider === 'foundry-local' : !!settings?.isFoundry && settings.baseUrl === baseUrl

  const input = (): AiSettingsInput => ({
    enabled,
    baseUrl,
    model,
    requestTimeoutSec: timeoutValue,
    ...(apiKey ? { apiKey } : {}),
    ...(clearApiKey ? { clearApiKey: true } : {})
  })

  const runTest = async (url = baseUrl) => {
    setBusy('test')
    setNotice(null)
    try {
      const result = await window.u365.ai.test({ baseUrl: url, ...(apiKey ? { apiKey } : {}) })
      setTested(result)
      setBaseUrl(result.baseUrl)
      if (!result.models.length) {
        setNotice({
          tone: 'info',
          text:
            result.provider === 'foundry-local'
              ? 'Connected to Foundry Local, but no models are downloaded yet. Run "foundry run phi-4-mini" in a terminal, then test again.'
              : 'Connected, but the server lists no models.'
        })
      } else {
        if (!result.models.some((item) => item.id === model)) {
          setModel((result.models.find((item) => item.loaded) ?? result.models[0]).id)
        }
        setNotice({
          tone: 'success',
          text: `Connected to ${result.provider === 'foundry-local' ? 'Foundry Local' : 'an OpenAI-compatible server'} in ${result.latencyMs} ms. ${result.models.length} model${result.models.length === 1 ? '' : 's'} available.`
        })
      }
    } catch (err) {
      setTested(null)
      setNotice({ tone: 'error', text: message(err, 'The endpoint could not be reached.') })
    } finally {
      setBusy('')
    }
  }

  const detect = async (start = false) => {
    setBusy(start ? 'start' : 'detect')
    setNotice(null)
    try {
      const result = start ? await window.u365.ai.startFoundry() : await window.u365.ai.detectFoundry()
      setDetected(result)
      if (result.running && result.baseUrl) {
        setBaseUrl(result.baseUrl)
        setBusy('')
        await runTest(result.baseUrl)
        return
      }
    } catch (err) {
      setDetected(null)
      setNotice({ tone: 'error', text: message(err, 'Foundry Local could not be detected.') })
    } finally {
      setBusy('')
    }
  }

  const persist = async () => {
    const saved = await save(input())
    setApiKey('')
    setClearApiKey(false)
    setBaseUrl(saved.baseUrl)
    return saved
  }

  const submit = async () => {
    setBusy('save')
    setNotice(null)
    try {
      const saved = await persist()
      setNotice({
        tone: 'success',
        text:
          saved.enabled && saved.model
            ? 'Saved. Query Studio can now generate and explain queries with this model.'
            : saved.enabled
              ? 'Saved. Choose a model to start using Local AI.'
              : 'Saved. Local AI is turned off.'
      })
    } catch (err) {
      setNotice({ tone: 'error', text: message(err, 'Settings could not be saved.') })
    } finally {
      setBusy('')
    }
  }

  const loadModel = async () => {
    setBusy('load')
    setNotice({ tone: 'info', text: `Loading ${model} into memory. This can take a minute the first time…` })
    try {
      await persist()
      await window.u365.ai.loadModel(model)
      setBusy('')
      await runTest(baseUrl)
    } catch (err) {
      setNotice({ tone: 'error', text: message(err, 'The model could not be loaded.') })
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <Checkbox
        label="Use Local AI in Query Studio"
        description="Adds Generate and Explain to Query Studio."
        checked={enabled}
        onChange={(event) => setEnabled(event.target.checked)}
      />

      <Field
        label="Endpoint"
        hint="An OpenAI-compatible URL on this computer, ending in /v1. Foundry Local picks its port when it starts; Detect finds it."
      >
        {(id) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <TextInput
              id={id}
              value={baseUrl}
              spellCheck={false}
              placeholder="http://127.0.0.1:5273/v1"
              onChange={(event) => setBaseUrl(event.target.value)}
              className="font-mono sm:flex-1"
            />
            <div className="flex gap-2">
              <Button
                variant="secondary"
                icon={<Search aria-hidden className="size-4" />}
                loading={busy === 'detect'}
                disabled={!!busy}
                onClick={() => void detect()}
              >
                Detect Foundry Local
              </Button>
              <Button
                variant="secondary"
                icon={<PlugZap aria-hidden className="size-4" />}
                loading={busy === 'test'}
                disabled={!!busy || !baseUrl.trim()}
                onClick={() => void runTest()}
              >
                Test connection
              </Button>
            </div>
          </div>
        )}
      </Field>

      {detected && !detected.running && (
        <Alert tone="info" title={detected.installed ? 'Foundry Local is not running' : 'Foundry Local not found'}>
          <p>{detected.message}</p>
          {detected.installed && (
            <Button size="sm" className="mt-2" loading={busy === 'start'} disabled={!!busy} onClick={() => void detect(true)}>
              Start Foundry Local
            </Button>
          )}
        </Alert>
      )}

      <Field
        label="Model"
        hint={
          testedHere
            ? isFoundry
              ? 'Downloaded Foundry Local models. Loaded models answer immediately; others load on first use.'
              : 'Models reported by the server.'
            : 'Test the connection to list the available models, or type a model id.'
        }
      >
        {(id) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            {testedHere?.models.length ? (
              <Select id={id} value={model} onChange={(event) => setModel(event.target.value)} className="sm:flex-1">
                {!testedHere.models.some((item) => item.id === model) && (
                  <option value={model}>{model || 'Choose a model'}</option>
                )}
                {testedHere.models.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                    {item.loaded ? ' (loaded)' : ''}
                  </option>
                ))}
              </Select>
            ) : (
              <TextInput
                id={id}
                value={model}
                spellCheck={false}
                placeholder="Phi-4-mini-instruct-generic-cpu"
                onChange={(event) => setModel(event.target.value)}
                className="font-mono sm:flex-1"
              />
            )}
            {isFoundry && modelInfo && !modelInfo.loaded && (
              <Button
                variant="secondary"
                icon={<Cpu aria-hidden className="size-4" />}
                loading={busy === 'load'}
                disabled={!!busy}
                onClick={() => void loadModel()}
              >
                Load model
              </Button>
            )}
          </div>
        )}
      </Field>

      <details className="group rounded-lg ring-1 ring-slate-200 dark:ring-slate-700">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700 select-none dark:text-slate-300">
          Advanced
        </summary>
        <div className="grid gap-4 border-t border-slate-200 p-3 sm:grid-cols-2 dark:border-slate-700">
          <Field
            label="Request timeout (seconds)"
            error={timeoutError || undefined}
            hint="Small models on a CPU can take a minute or more."
          >
            {(id) => (
              <TextInput id={id} inputMode="numeric" value={timeoutSec} onChange={(event) => setTimeoutSec(event.target.value)} />
            )}
          </Field>
          <Field
            label="API key (optional)"
            hint={
              settings.hasApiKey && !clearApiKey
                ? 'A key is saved and encrypted on this device. Type a new one to replace it.'
                : 'Foundry Local and Ollama do not need one. Stored encrypted.'
            }
          >
            {(id) => (
              <div className="space-y-2">
                <TextInput
                  id={id}
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  placeholder={settings.hasApiKey && !clearApiKey ? '••••••••' : ''}
                  onChange={(event) => setApiKey(event.target.value)}
                />
                {settings.hasApiKey && (
                  <Checkbox
                    label="Remove the saved key"
                    checked={clearApiKey}
                    onChange={(event) => setClearApiKey(event.target.checked)}
                  />
                )}
              </div>
            )}
          </Field>
        </div>
      </details>

      {notice && (
        <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Alert>
      )}

      <div className="flex items-center gap-3">
        <Button loading={busy === 'save'} disabled={!!busy || !!timeoutError || !baseUrl.trim()} onClick={() => void submit()}>
          Save
        </Button>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Only table and column names, your request and the query text are sent, and only to this endpoint. Record data is never
          sent.
        </p>
      </div>
    </>
  )
}

function FoundryHelp() {
  return (
    <section
      aria-labelledby="foundry-help-heading"
      className="space-y-3 rounded-xl bg-white p-5 text-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
    >
      <h2 id="foundry-help-heading" className="font-semibold">
        Set up Foundry Local
      </h2>
      <ol className="list-decimal space-y-3 pl-5 text-slate-600 dark:text-slate-300">
        <Step title="Install Foundry Local">
          <Code>winget install Microsoft.FoundryLocal</Code>
          <span className="text-xs text-slate-500 dark:text-slate-400">macOS:</span>
          <Code>brew install microsoft/foundrylocal/foundrylocal</Code>
        </Step>
        <Step title="Download and start a model (the first run downloads a few GB)">
          <Code>foundry run phi-4-mini</Code>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Versions before 0.14 use “foundry model run phi-4-mini”.
          </span>
        </Step>
        <Step title="Optional: keep the same port across restarts">
          <Code>foundry config set port 5273</Code>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Otherwise Foundry Local picks a new port each time; Utilities365 finds it again automatically.
          </span>
        </Step>
        <Step title='Click "Detect Foundry Local", pick the model, then Save.' />
      </ol>
    </section>
  )
}

/** Mirrors the main process's normalization closely enough to match a tested URL to the field. */
function normalizedGuess(raw: string): string {
  try {
    const url = new URL(raw.trim())
    let path = url.pathname.replace(/\/+$/, '')
    if (path.endsWith('/chat/completions')) path = path.slice(0, -'/chat/completions'.length)
    return `${url.origin}${path || '/v1'}`
  } catch {
    return raw
  }
}

function Step({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <li className="space-y-1.5">
      <p className="font-medium text-slate-700 dark:text-slate-200">{title}</p>
      {children && <div className="flex flex-col items-start gap-1.5">{children}</div>}
    </li>
  )
}

function Code({ children }: { children: string }) {
  return (
    <code className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-800 dark:bg-slate-800 dark:text-slate-200">
      {children}
    </code>
  )
}
