import type { ReactNode } from 'react'
import { CornerDownRight } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { cn } from '@/lib/cn'
import { MAX_LINK_DEPTH, selectedColumns, type FetchTarget } from './guidedFetch'

export type RelatedMode = 'columns' | 'join'

interface RelatedTablesProps {
  xml: string
  targets: FetchTarget[]
  /** Apply-to key of the selected table. */
  selected: string
  onSelect: (key: string) => void
  mode: RelatedMode
  onModeChange: (mode: RelatedMode) => void
  tableText: (name: string) => string
  disabled?: boolean
  /** Column checklist for the selected table. */
  columnPicker: ReactNode
  /** Relationship, alias and join-type form that joins from the selected table. */
  joinForm: ReactNode
}

function columnSummary(xml: string, key: string) {
  try {
    const { all, names } = selectedColumns(xml, key)
    if (all) return 'All columns'
    if (!names.size) return 'No columns'
    return names.size === 1 ? '1 column' : `${names.size} columns`
  } catch {
    return ''
  }
}

/** Joined tables as a tree; the selected one can get columns or further joins without leaving the tab. */
export function RelatedTables({
  xml,
  targets,
  selected,
  onSelect,
  mode,
  onModeChange,
  tableText,
  disabled,
  columnPicker,
  joinForm
}: RelatedTablesProps) {
  // Children follow their parent, in document order.
  const ordered: FetchTarget[] = []
  const visit = (parentKey: string | null) => {
    for (const item of targets.filter((target) => target.parentKey === parentKey)) {
      ordered.push(item)
      visit(item.key)
    }
  }
  visit(null)
  const current = targets.find((item) => item.key === selected)
  const isLink = !!current && current.depth > 0
  const canJoin = !!current && current.depth < MAX_LINK_DEPTH
  const activeMode: RelatedMode = !isLink ? 'join' : !canJoin ? 'columns' : mode
  const currentName = current ? `${tableText(current.name)}${current.key ? ` — ${current.key}` : ''}` : 'the selected table'

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-sm font-medium">Tables in this query</span>
        <ul aria-label="Tables in this query" className="space-y-0.5 rounded-md p-1 ring-1 ring-slate-200 dark:ring-slate-700">
          {ordered.map((item) => {
            const active = item.key === selected
            const columns = columnSummary(xml, item.key)
            return (
              <li key={item.key || '(base)'}>
                <button
                  type="button"
                  disabled={disabled}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => !active && onSelect(item.key)}
                  style={{ paddingLeft: `${0.5 + item.depth * 1}rem` }}
                  className={cn(
                    'flex w-full min-w-0 items-center gap-1.5 rounded py-1.5 pr-2 text-left text-xs',
                    active
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-100'
                      : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60'
                  )}
                >
                  {item.depth > 0 && <CornerDownRight aria-hidden className="size-3 shrink-0 text-slate-400" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{tableText(item.name)}</span>
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {item.key ? (
                        <>
                          <span className="font-mono">{item.key}</span> · {item.linkType === 'outer' ? 'outer' : 'inner'} ·{' '}
                        </>
                      ) : (
                        'Base table · '
                      )}
                      {columns}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {ordered.length === 1 && (
          <p className="text-xs text-slate-500 dark:text-slate-400">No related tables yet. Join one below.</p>
        )}
      </div>
      <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Working on <span className="font-medium text-slate-700 dark:text-slate-200">{currentName}</span>
          {!isLink && '. Pick its columns on the Columns tab.'}
        </p>
        {isLink && canJoin && (
          <SegmentedControl
            label="Related table action"
            value={activeMode}
            disabled={disabled}
            onChange={onModeChange}
            options={[
              { value: 'columns', label: 'Columns' },
              { value: 'join', label: 'Join a table' }
            ]}
          />
        )}
        {activeMode === 'columns' ? columnPicker : joinForm}
        {isLink && !canJoin && (
          <p role="note" className="text-xs text-slate-500 dark:text-slate-400">
            Two levels deep — the builder stops here. Edit the XML to join further.
          </p>
        )}
      </div>
    </div>
  )
}
