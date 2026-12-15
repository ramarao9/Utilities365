import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, Eraser } from 'lucide-react'
import { getCliData } from '@/domain/services/CliParsingService'
import { PerformCrmAction } from '@/domain/services/CLI/CrmCliService'
import { getIntelliSenseForText, getUpdatedInputOnSelection } from '@/domain/services/CLI/IntelliSense/IntelliSenseService'
import type { CliData } from '@/domain/interfaces/CliData'
import type { CliInput } from '@/domain/interfaces/CliInput'
import type { CLIVerb } from '@/domain/interfaces/CliIntelliSense'
import { CliResponseType, type CliResponse } from '@/domain/interfaces/CliResponse'
import { IntelliSenseMenu, groupVerbs, type VerbGroup } from '@/components/cli/IntelliSenseMenu'
import { TerminalOutput } from '@/components/cli/TerminalOutput'
import { Spinner } from '@/components/ui/Spinner'
import { useCliSession } from '@/store/cliSession'
import { limitCliResult } from './limitResults'

interface Suggestions {
  groups: VerbGroup[]
  /** Verbs in displayed order, for keyboard navigation. */
  flat: CLIVerb[]
  left: number
}

const noSuggestions: Suggestions = { groups: [], flat: [], left: 0 }

export function CliPage() {
  const { outputs, history, append, pushHistory, setVariable, clear } = useCliSession()

  const [input, setInput] = useState<CliInput>({ text: '' })
  const [suggestions, setSuggestions] = useState<Suggestions>(noSuggestions)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [cancelable, setCancelable] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const measureCanvas = useRef<HTMLCanvasElement | null>(null)
  const suggestRequest = useRef(0)
  /** The command a multi-step prompt belongs to. */
  const pendingCommand = useRef<CliData | null>(null)

  const multiStep = Boolean(input.isPartOfMultiInputRequest)

  // Keep the latest output in view.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [outputs.length, busy])

  useEffect(() => {
    if (busy) return
    if (multiStep) textareaRef.current?.focus()
    else inputRef.current?.focus()
  }, [busy, multiStep])

  // --- IntelliSense ---------------------------------------------------------

  const caretLeft = (text: string, caret: number): number => {
    const el = inputRef.current
    if (!el) return 0
    measureCanvas.current ??= document.createElement('canvas')
    const ctx = measureCanvas.current.getContext('2d')
    if (!ctx) return 0
    ctx.font = getComputedStyle(el).font
    return Math.min(ctx.measureText(text.substring(0, caret)).width, el.clientWidth - 200)
  }

  const closeSuggestions = () => {
    suggestRequest.current += 1
    setSuggestions(noSuggestions)
    setActiveIndex(-1)
  }

  const loadSuggestions = async (text: string, caret: number) => {
    const request = ++suggestRequest.current
    try {
      const result = await getIntelliSenseForText({ inputText: text, inputCaretPosition: caret })
      if (request !== suggestRequest.current) return // a newer keystroke won
      const groups = groupVerbs(result.results ?? [])
      setSuggestions({ groups, flat: groups.flatMap((g) => g.verbs), left: caretLeft(text, caret) })
      setActiveIndex(-1)
    } catch (err) {
      if (request === suggestRequest.current) setSuggestions(noSuggestions)
      console.warn('IntelliSense failed', err)
    }
  }

  const pick = async (verb: CLIVerb) => {
    const el = inputRef.current
    const caret = el?.selectionStart ?? input.text.length
    const updated = await getUpdatedInputOnSelection({ inputText: el?.value ?? input.text, inputCaretPosition: caret }, verb)
    setInput({ text: updated.inputText })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(updated.inputCaretPosition, updated.inputCaretPosition)
    })
    await loadSuggestions(updated.inputText, updated.inputCaretPosition)
  }

  // --- Running commands -----------------------------------------------------

  const run = async (cliData: CliData, echo: string, isStep: boolean) => {
    setBusy(true)
    setCancelable(cliData.action?.toLowerCase() === 'execute' && cliData.target?.toLowerCase() === 'fetchxml' && isStep)
    setProgress(null)
    const controller = new AbortController()
    abort.current = controller
    let response: CliResponse
    try {
      response = await PerformCrmAction(cliData, { signal: controller.signal, onProgress: setProgress })
    } catch (err) {
      response = { type: CliResponseType.Error, success: false, message: (err as Error).message || 'Command failed.' }
    }

    if (!isStep) pushHistory(echo)
    if (
      cliData.cliOutput?.render &&
      response.type !== CliResponseType.RequestAdditionalUserInput &&
      response.type !== CliResponseType.RequestAdditionalMultiLineUserInput &&
      response.type !== CliResponseType.Error
    ) {
      response = { ...response, type: cliData.cliOutput.format.toUpperCase() as CliResponseType }
    }
    const limited = limitCliResult(response.response)
    response = { ...response, response: limited.value }
    setVariable(cliData.outputVariable || 'result', response.response)

    const echoLine: CliResponse = { type: CliResponseType.TEXT, success: true, message: isStep ? echo : `>${echo}` }
    const needsMore =
      response.type === CliResponseType.RequestAdditionalUserInput ||
      response.type === CliResponseType.RequestAdditionalMultiLineUserInput

    if (needsMore) {
      append(echoLine)
      pendingCommand.current = cliData
      setInput({
        text: '',
        placeholder: response.userInputMessage,
        isMultiline: response.type === CliResponseType.RequestAdditionalMultiLineUserInput,
        isPartOfMultiInputRequest: true,
        step: input.step
      })
    } else {
      const notice: CliResponse[] = limited.truncated
        ? [{ type: CliResponseType.TEXT, success: true, message: 'Output truncated to at most 100 array entries.' }]
        : []
      append(echoLine, response, ...notice)
      pendingCommand.current = null
      setInput({ text: '' })
    }
    setHistoryIndex(-1)
    setBusy(false)
    setCancelable(false)
    abort.current = null
  }

  const execute = async () => {
    const text = input.text.trim()
    closeSuggestions()
    if (!text) return
    const cliData = getCliData(text)
    if (!cliData) return
    const action = cliData.action?.toLowerCase()
    if (action === 'cls' || action === 'clear') {
      clear()
      setInput({ text: '' })
      return
    }
    await run(cliData, text, false)
  }

  const submitStep = async () => {
    const command = pendingCommand.current
    if (!command) return
    const step: CliInput = { ...input, step: (input.step ?? 0) + 1 }
    command.steps = [...(command.steps ?? []), step]
    await run(command, input.text, true)
  }

  const cancelStep = () => {
    pendingCommand.current = null
    append({ type: CliResponseType.TEXT, success: true, message: '^C' })
    setInput({ text: '' })
  }

  // --- Keyboard -------------------------------------------------------------

  const fromHistory = (direction: 1 | -1) => {
    if (history.length === 0) return
    let next = historyIndex === -1 ? (direction === -1 ? history.length - 1 : -1) : historyIndex + direction
    if (next >= history.length) next = -1
    if (next < -1) next = 0
    setHistoryIndex(next < 0 ? -1 : next)
    setInput({ text: next < 0 ? '' : history[next] })
  }

  const onKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    const open = suggestions.flat.length > 0
    switch (ev.key) {
      case 'Tab':
        ev.preventDefault()
        if (open && activeIndex >= 0) void pick(suggestions.flat[activeIndex])
        else if (open && suggestions.flat.length === 1) void pick(suggestions.flat[0])
        else void loadSuggestions(ev.currentTarget.value, ev.currentTarget.selectionStart ?? 0)
        return
      case 'Enter':
        ev.preventDefault()
        if (open && activeIndex >= 0) void pick(suggestions.flat[activeIndex])
        else void execute()
        return
      case 'Escape':
        closeSuggestions()
        return
      case 'ArrowDown':
        ev.preventDefault()
        if (open) setActiveIndex((i) => Math.min(i + 1, suggestions.flat.length - 1))
        else fromHistory(1)
        return
      case 'ArrowUp':
        ev.preventDefault()
        if (open && activeIndex >= 0) setActiveIndex((i) => i - 1)
        else fromHistory(-1)
        return
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'Home':
      case 'End':
        closeSuggestions()
        return
      case 'l':
        if (ev.ctrlKey) {
          ev.preventDefault()
          clear()
        }
        return
    }
  }

  const onStepKeyDown = (ev: KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.key === 'Escape' || (ev.key === 'c' && ev.ctrlKey)) {
      ev.preventDefault()
      cancelStep()
      return
    }
    // Multi-line prompts submit with Ctrl/Cmd+Enter; single-line with Enter.
    const submit = ev.key === 'Enter' && (!input.isMultiline || ev.ctrlKey || ev.metaKey)
    if (submit) {
      ev.preventDefault()
      void submitStep()
    }
  }

  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-200">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-xs text-slate-500">
        <span>
          <kbd className="font-sans">Tab</kbd> suggestions · <kbd className="font-sans">↑/↓</kbd> history · <code>cls</code>{' '}
          clears
        </span>
        <button
          type="button"
          onClick={clear}
          className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-slate-800 hover:text-slate-300"
        >
          <Eraser className="size-3.5" /> Clear
        </button>
        {busy && cancelable && (
          <button type="button" onClick={() => abort.current?.abort()} className="rounded px-2 py-1 hover:bg-slate-800">
            Cancel Fetch
          </button>
        )}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto px-4 py-3" onClick={() => !busy && inputRef.current?.focus()}>
        {outputs.map((o, i) => (
          <TerminalOutput key={i} output={o} />
        ))}

        {busy ? (
          <div className="py-1 text-slate-400">
            <Spinner className="size-4" />
            {progress !== null && <span>Processed {progress} rows</span>}
          </div>
        ) : multiStep ? (
          <div className="py-1">
            <textarea
              ref={textareaRef}
              rows={input.isMultiline ? 6 : 1}
              value={input.text}
              placeholder={input.placeholder}
              onChange={(e) => setInput({ ...input, text: e.target.value })}
              onKeyDown={onStepKeyDown}
              spellCheck={false}
              className="w-full resize-y rounded-md bg-slate-900 px-3 py-2 font-mono text-[13px] text-slate-100 ring-1 ring-slate-700 placeholder:text-slate-500 focus:ring-brand-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">{input.isMultiline ? 'Ctrl+Enter' : 'Enter'} to submit · Esc to cancel</p>
          </div>
        ) : (
          <div className="relative flex items-center gap-1 py-1">
            <ChevronRight aria-hidden className="size-4 shrink-0 text-emerald-400" />
            <div className="relative flex-1">
              <input
                ref={inputRef}
                aria-label="Command"
                value={input.text}
                onChange={(e) => {
                  setInput({ text: e.target.value })
                  void loadSuggestions(e.target.value, e.target.selectionStart ?? e.target.value.length)
                }}
                onKeyDown={onKeyDown}
                onBlur={closeSuggestions}
                spellCheck={false}
                autoComplete="off"
                className="w-full bg-transparent font-mono text-[13px] text-slate-100 caret-emerald-400 outline-none"
              />
              {suggestions.flat.length > 0 && (
                <IntelliSenseMenu groups={suggestions.groups} activeIndex={activeIndex} left={suggestions.left} onPick={pick} />
              )}
            </div>
          </div>
        )}
        <div className="h-48" aria-hidden />
      </div>
    </div>
  )
}
