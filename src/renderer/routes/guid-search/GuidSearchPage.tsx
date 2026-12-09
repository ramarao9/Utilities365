import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useLoaderData } from 'react-router'
import { Copy, ExternalLink, Eraser, Link2, Search } from 'lucide-react'
import { getRecordUrl } from '@/domain/helpers/crmutil'
import { getEntities } from '@/domain/services/CrmMetadataService'
import { batchRetrieveMultipleRequests, retrieveMultiple } from '@/lib/dataverse'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Checkbox, Field, TextInput } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { normalizeGuid, searchGuid, toSearchableEntities, type GuidMatch } from './search'

export const guidSearchLoader = async () => toSearchableEntities(await getEntities())

type Status =
  | { kind: 'idle' }
  | { kind: 'searching'; done: number; total: number }
  | { kind: 'found'; match: GuidMatch }
  | { kind: 'none' }
  | { kind: 'error'; message: string }

export function GuidSearchPage() {
  const entities = useLoaderData<typeof guidSearchLoader>()
  const [guidText, setGuidText] = useState('')
  const [allTables, setAllTables] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [guidError, setGuidError] = useState<string>()
  const abort = useRef<AbortController | null>(null)

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return f ? entities.filter((e) => e.displayName.toLowerCase().includes(f) || e.logicalName.includes(f)) : entities
  }, [entities, filter])

  const search = async (ev: FormEvent) => {
    ev.preventDefault()
    const guid = normalizeGuid(guidText)
    if (!guid) {
      setGuidError('Enter a GUID like 00000000-0000-0000-0000-000000000000.')
      return
    }
    setGuidError(undefined)
    const targets = allTables ? entities : entities.filter((e) => selected.has(e.logicalName))
    if (targets.length === 0) {
      setStatus({ kind: 'error', message: 'Select at least one table to search.' })
      return
    }

    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setStatus({ kind: 'searching', done: 0, total: targets.length })
    try {
      const match = await searchGuid(guid, targets, batchRetrieveMultipleRequests, retrieveMultiple, {
        signal: controller.signal,
        onProgress: (done, total) => !controller.signal.aborted && setStatus({ kind: 'searching', done, total })
      })
      if (!controller.signal.aborted) setStatus(match ? { kind: 'found', match } : { kind: 'none' })
    } catch (err) {
      if (!controller.signal.aborted) setStatus({ kind: 'error', message: (err as Error).message })
    }
  }

  const reset = () => {
    abort.current?.abort()
    setGuidText('')
    setGuidError(undefined)
    setAllTables(true)
    setSelected(new Set())
    setStatus({ kind: 'idle' })
  }

  const toggle = (logicalName: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(logicalName)) next.delete(logicalName)
      else next.add(logicalName)
      return next
    })

  const searching = status.kind === 'searching'

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">GUID Search</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Find which table a record id belongs to. Searches {entities.length} tables.
        </p>
      </header>

      <form
        onSubmit={search}
        className="space-y-4 rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
      >
        <Field label="GUID" required error={guidError}>
          {(id) => (
            <TextInput
              id={id}
              autoFocus
              value={guidText}
              onChange={(e) => setGuidText(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              className="font-mono"
              spellCheck={false}
            />
          )}
        </Field>

        <Checkbox label="Search all tables" checked={allTables} onChange={(e) => setAllTables(e.target.checked)} />

        {!allTables && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <TextInput
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter tables…"
                aria-label="Filter tables"
              />
              <span className="shrink-0 text-xs text-slate-500">{selected.size} selected</span>
            </div>
            <ul className="max-h-64 divide-y divide-slate-100 overflow-auto rounded-md ring-1 ring-slate-200 dark:divide-slate-800 dark:ring-slate-700">
              {visible.map((e) => (
                <li key={e.logicalName}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                    <input
                      type="checkbox"
                      checked={selected.has(e.logicalName)}
                      onChange={() => toggle(e.logicalName)}
                      className="size-4 accent-brand-600"
                    />
                    <span className="flex-1 truncate">{e.displayName}</span>
                    <span className="font-mono text-xs text-slate-400">{e.logicalName}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex gap-2">
          <Button type="submit" icon={<Search className="size-4" />} loading={searching}>
            Search
          </Button>
          <Button variant="secondary" icon={<Eraser className="size-4" />} onClick={reset}>
            Clear
          </Button>
        </div>

        {searching && (
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full bg-brand-500 transition-[width]"
              style={{ width: `${Math.round((status.done / Math.max(status.total, 1)) * 100)}%` }}
            />
          </div>
        )}
      </form>

      {status.kind === 'none' && <Alert tone="info">No record with this id was found in the selected tables.</Alert>}
      {status.kind === 'error' && (
        <Alert tone="error" title="Search failed">
          {status.message}
        </Alert>
      )}
      {status.kind === 'found' && <MatchCard match={status.match} />}
    </div>
  )
}

function MatchCard({ match }: { match: GuidMatch }) {
  const url = getRecordUrl(match.entity.logicalName, match.id)
  const copy = (text: string) => void window.u365.clipboard.writeText(text)
  return (
    <section className="rounded-xl bg-emerald-50 p-5 ring-1 ring-emerald-200 dark:bg-emerald-950/30 dark:ring-emerald-900">
      <h2 className="font-semibold text-emerald-800 dark:text-emerald-200">Match found</h2>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="text-slate-500">Table</dt>
        <dd>
          {match.entity.displayName} <span className="font-mono text-xs text-slate-500">({match.entity.logicalName})</span>
        </dd>
        <dt className="text-slate-500">Name</dt>
        <dd className={cn(!match.name && 'text-slate-400 italic')}>{match.name || '(no name)'}</dd>
        <dt className="text-slate-500">Id</dt>
        <dd className="font-mono text-xs">{match.id}</dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" icon={<ExternalLink className="size-4" />} onClick={() => void window.u365.shell.openExternal(url)}>
          Open record
        </Button>
        <Button size="sm" variant="secondary" icon={<Link2 className="size-4" />} onClick={() => copy(url)}>
          Copy URL
        </Button>
        <Button size="sm" variant="secondary" icon={<Copy className="size-4" />} onClick={() => copy(match.id)}>
          Copy id
        </Button>
      </div>
    </section>
  )
}
