import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { TextInput } from '@/components/ui/Field'
import { cn } from '@/lib/cn'

interface ColumnPickerProps {
  /** Logical names of the target table's readable columns; empty while metadata is unavailable. */
  columns: string[]
  /** Display text for a column (respects the friendly/logical toggle). */
  label: (name: string) => string
  /** Columns the target already selects. */
  inQuery: Set<string>
  /** The target already returns every column, so nothing can be added. */
  allColumns: boolean
  disabled?: boolean
  /** Shown instead of the list when there are no columns to pick from. */
  emptyText: string
  /** Returns true when the columns were added, which clears the selection. */
  onAdd: (names: string[]) => boolean
}

/** Searchable checklist that adds several columns to the query at once. */
export function ColumnPicker({ columns, label, inQuery, allColumns, disabled, emptyText, onAdd }: ColumnPickerProps) {
  const [search, setSearch] = useState('')
  const [checked, setChecked] = useState<Set<string>>(new Set())

  const sorted = useMemo(
    () =>
      columns
        .map((name) => ({ name, text: label(name) }))
        .sort((a, b) => a.text.localeCompare(b.text, undefined, { sensitivity: 'base' })),
    [columns, label]
  )
  const term = search.trim().toLowerCase()
  const shown = term
    ? sorted.filter(({ name, text }) => name.toLowerCase().includes(term) || text.toLowerCase().includes(term))
    : sorted
  // Only columns that are still available count; a column added from the XML drops out of the selection.
  const pending = columns.filter((name) => checked.has(name) && !inQuery.has(name))
  const addable = shown.filter(({ name }) => !inQuery.has(name))
  const locked = disabled || allColumns || !columns.length

  const toggle = (name: string) =>
    setChecked((previous) => {
      const next = new Set(previous)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  const add = () => {
    if (pending.length && onAdd(pending)) setChecked(new Set())
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
        <TextInput
          type="search"
          aria-label="Search columns"
          placeholder="Search columns…"
          value={search}
          disabled={locked}
          spellCheck={false}
          className="pl-8"
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span aria-live="polite">{pending.length ? `${pending.length} selected` : `${inQuery.size} in query`}</span>
        <span className="flex gap-1">
          <Button
            size="sm"
            variant="ghost"
            disabled={locked || !addable.length || addable.every(({ name }) => checked.has(name))}
            onClick={() => setChecked((previous) => new Set([...previous, ...addable.map(({ name }) => name)]))}
          >
            {term ? 'Select matches' : 'Select all'}
          </Button>
          <Button size="sm" variant="ghost" disabled={locked || !pending.length} onClick={() => setChecked(new Set())}>
            Clear
          </Button>
        </span>
      </div>
      {allColumns ? (
        <p className="rounded-md p-3 text-xs text-slate-500 ring-1 ring-slate-200 dark:text-slate-400 dark:ring-slate-700">
          This table already returns all columns. Replace that in the XML to pick specific columns.
        </p>
      ) : (
        <div
          role="group"
          aria-label="Columns"
          className="max-h-64 overflow-auto rounded-md py-1 ring-1 ring-slate-200 dark:ring-slate-700"
        >
          {!columns.length && <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">{emptyText}</p>}
          {columns.length > 0 && !shown.length && (
            <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">No columns match “{search.trim()}”.</p>
          )}
          {shown.map(({ name, text }) => {
            const added = inQuery.has(name)
            return (
              <label
                key={name}
                title={text}
                className={cn(
                  'flex items-center gap-2 px-3 py-1 text-xs',
                  added || locked
                    ? 'text-slate-400 dark:text-slate-500'
                    : 'cursor-pointer text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60'
                )}
              >
                <input
                  type="checkbox"
                  className="size-3.5 shrink-0 accent-brand-600"
                  checked={added || checked.has(name)}
                  disabled={added || locked}
                  onChange={() => toggle(name)}
                />
                <span className="min-w-0 flex-1 truncate">{text}</span>
                {added && <span className="shrink-0 text-[10px] tracking-wide uppercase">In query</span>}
              </label>
            )
          })}
        </div>
      )}
      <Button size="sm" disabled={locked || !pending.length} onClick={add}>
        {pending.length > 1 ? `Add ${pending.length} columns` : 'Add column'}
      </Button>
    </div>
  )
}
