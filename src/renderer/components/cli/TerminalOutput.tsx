import { memo, useMemo, useState } from 'react'
import { JSONTree } from 'react-json-tree'
import { Copy, ExternalLink, Link2, Table2 } from 'lucide-react'
import { getOdataUrl, getRecordUrl } from '@/domain/helpers/crmutil'
import { CliResponseType, type CliResponse } from '@/domain/interfaces/CliResponse'
import type { EntityReference } from '@/domain/interfaces/EntityReference'
import { cn } from '@/lib/cn'
import { writeClipboard } from '@/lib/clipboard'

const jsonTheme = {
  scheme: 'u365',
  author: 'utilities365',
  base00: 'transparent',
  base01: '#393939',
  base02: '#515151',
  base03: '#747369',
  base04: '#a09f93',
  base05: '#d3d0c8',
  base06: '#e8e6df',
  base07: '#f2f0ec',
  base08: '#f44747',
  base09: '#b5cea8',
  base0A: '#ffcc66',
  base0B: '#ce9178',
  base0C: '#66cccc',
  base0D: '#9cdcfe',
  base0E: '#cc99cc',
  base0F: '#d27b53'
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function useCopyFeedback() {
  const [message, setMessage] = useState('')
  const copy = async (text: string) => {
    try {
      await writeClipboard(text)
      setMessage('Copied to clipboard.')
    } catch (error) {
      setMessage(`Could not copy: ${error instanceof Error ? error.message : 'Clipboard access failed.'}`)
    }
  }
  return { copy, message }
}

type RecordLink = (key: string, row: Record<string, unknown>) => string | undefined

/** `terminal` is the always-dark CLI look; `surface` follows the app's light/dark theme. */
export type TableAppearance = 'terminal' | 'surface'

const tableStyles: Record<TableAppearance, Record<string, string>> = {
  terminal: {
    frame: 'ring-slate-700',
    head: 'bg-slate-800 text-slate-300',
    body: 'divide-slate-800',
    row: 'hover:bg-slate-800/60',
    cell: 'text-slate-200',
    link: 'text-sky-300 focus-visible:outline-sky-400',
    copy: 'text-slate-400 hover:bg-slate-700 hover:text-white',
    note: 'text-slate-500',
    status: 'text-slate-300'
  },
  surface: {
    frame: 'bg-white ring-slate-200 dark:bg-slate-900 dark:ring-slate-700',
    head: 'bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    body: 'divide-slate-100 dark:divide-slate-800',
    row: 'hover:bg-slate-50 dark:hover:bg-slate-800/60',
    cell: 'text-slate-800 dark:text-slate-200',
    link: 'text-brand-700 focus-visible:outline-brand-500 dark:text-sky-300',
    copy: 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-white',
    note: 'text-slate-500 dark:text-slate-400',
    status: 'text-slate-600 dark:text-slate-300'
  }
}

interface TableSelection {
  selected: Set<number>
  selectable: (row: Record<string, unknown>) => boolean
  toggleRow: (index: number) => void
  toggleAll: () => void
}

export const TerminalOutput = memo(function TerminalOutput({
  output,
  selection,
  columnLabel,
  recordLink,
  appearance = 'terminal',
  hiddenColumns,
  columns,
  fill = false
}: {
  output: CliResponse
  selection?: TableSelection
  appearance?: TableAppearance
  /** Table fills its container's height and scrolls inside it, instead of capping at a fixed height. */
  fill?: boolean
  /** Result keys left out of the table; rows keep them for links and selection. */
  hiddenColumns?: ReadonlySet<string>
  /** Column order to show, including columns no row has a value for; defaults to the rows' keys. */
  columns?: readonly string[]
  /** Header text for a result key; the key itself is shown as a tooltip when they differ. */
  columnLabel?: (key: string) => string
  /** URL that opens the row's record when this cell is clicked, or undefined for plain text. */
  recordLink?: RecordLink
}) {
  switch (output.type) {
    case CliResponseType.Table:
      return (
        <TableOutput
          output={output}
          selection={selection}
          columnLabel={columnLabel}
          recordLink={recordLink}
          appearance={appearance}
          hiddenColumns={hiddenColumns}
          columns={columns}
          fill={fill}
        />
      )
    case CliResponseType.JSON:
      return (
        <div className="py-1 text-xs [&_ul]:!bg-transparent">
          {output.message && <p className="text-slate-400">{output.message}</p>}
          <JSONTree
            data={output.response}
            theme={jsonTheme}
            invertTheme={false}
            shouldExpandNodeInitially={(_k, _d, level) => level < 2}
          />
        </div>
      )
    case CliResponseType.Error:
      return <Line className="text-red-400">{output.message}</Line>
    case CliResponseType.RECORD_OPEN:
      return (
        <>
          <Line>{output.message}</Line>
          <RecordInfo record={output.response as EntityReference} />
        </>
      )
    case CliResponseType.TEXT:
      return <Line className={output.message.startsWith('>') ? 'text-emerald-400' : undefined}>{output.message}</Line>
    default:
      return <Line>{output.message}</Line>
  }
})

function Line({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <pre className={cn('py-0.5 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-words', className)}>
      {children}
    </pre>
  )
}

function TableOutput({
  output,
  selection,
  columnLabel,
  recordLink,
  appearance,
  hiddenColumns,
  columns: requested,
  fill
}: {
  output: CliResponse
  selection?: TableSelection
  columnLabel?: (key: string) => string
  recordLink?: RecordLink
  appearance: TableAppearance
  hiddenColumns?: ReadonlySet<string>
  columns?: readonly string[]
  fill: boolean
}) {
  const style = tableStyles[appearance]
  const data = (output.response?.data ?? []) as Record<string, unknown>[]
  const idKey = output.response?.uniqueidattribute as string | undefined
  const columns = useMemo(
    () => (requested ?? [...new Set(data.flatMap((row) => Object.keys(row)))]).filter((key) => !hiddenColumns?.has(key)),
    [data, hiddenColumns, requested]
  )
  const { copy, message } = useCopyFeedback()
  const selectable = selection
    ? data.map((row, index) => (selection.selectable(row) ? index : -1)).filter((index) => index >= 0)
    : []

  if (columns.length === 0) return <Line>{output.message}</Line>

  return (
    <div className={fill ? 'flex h-full min-h-0 flex-col' : 'my-2'}>
      <div className={cn(fill ? 'min-h-0 flex-1' : 'max-h-[28rem]', 'overflow-auto rounded-md ring-1', style.frame)}>
        <table className="min-w-full text-left font-mono text-xs">
          <thead className={cn('sticky top-0', style.head)}>
            <tr>
              {selection && (
                <th scope="col" className="px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="Select all eligible preview rows"
                    checked={selectable.length > 0 && selectable.every((index) => selection.selected.has(index))}
                    disabled={selectable.length === 0}
                    onChange={selection.toggleAll}
                  />
                </th>
              )}
              {columns.map((c) => {
                const label = columnLabel?.(c) ?? c
                return (
                  <th
                    key={c}
                    scope="col"
                    title={label === c ? undefined : c}
                    className="px-3 py-2 font-semibold whitespace-nowrap"
                  >
                    {label}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody className={cn('divide-y', style.body)}>
            {data.map((row, i) => (
              <tr key={`${idKey ? String(row[idKey]) : ''}_${i}`} className={style.row}>
                {selection && (
                  <td className="px-3 py-1.5">
                    <input
                      type="checkbox"
                      aria-label={`Select preview row ${i + 1}`}
                      checked={selection.selected.has(i)}
                      disabled={!selection.selectable(row)}
                      onChange={() => selection.toggleRow(i)}
                    />
                  </td>
                )}
                {columns.map((c) => {
                  const value = row[c]
                  const text = value == null ? '' : String(value)
                  const url = text ? recordLink?.(c, row) : undefined
                  return (
                    <td key={c} className={cn('px-3 py-1.5 whitespace-nowrap', style.cell)}>
                      {url ? (
                        <a
                          href={url}
                          title="Open record in Dataverse"
                          onClick={(event) => {
                            event.preventDefault()
                            void window.u365.shell.openExternal(url)
                          }}
                          className={cn(
                            'group inline-flex items-center gap-1 underline-offset-2 hover:underline focus-visible:outline-2',
                            style.link
                          )}
                        >
                          {text}
                          <ExternalLink
                            aria-hidden
                            className="size-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                          />
                        </a>
                      ) : (
                        text
                      )}
                      {typeof value === 'string' && GUID.test(value) && (
                        <button
                          type="button"
                          aria-label={`Copy ${c}: ${value}`}
                          title="Copy GUID"
                          onClick={() => void copy(value)}
                          className={cn('ml-2 rounded p-1 focus-visible:outline focus-visible:outline-2', style.copy)}
                        >
                          <Copy aria-hidden className="size-3.5" />
                        </button>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={cn('mt-1 shrink-0 text-xs tabular-nums', style.note)}>
        Rows: {data.length}
        {selection && ` · Selected: ${selection.selected.size}`}
      </p>
      {output.message && <p className={cn('mt-1 shrink-0 text-xs', style.note)}>{output.message}</p>}
      <p role="status" className={cn('mt-1 shrink-0 text-xs empty:hidden', style.status)}>
        {message}
      </p>
    </div>
  )
}

function RecordInfo({ record }: { record: EntityReference }) {
  const { copy, message } = useCopyFeedback()
  const actions = [
    { label: 'Copy name', Icon: Copy, run: () => copy(record.name) },
    { label: 'Copy record URL', Icon: Link2, run: () => copy(getRecordUrl(record.logicalname, record.id)) },
    ...(record.entitySetName
      ? [{ label: 'Copy OData URL', Icon: Table2, run: () => copy(getOdataUrl(record.entitySetName!, record.id)) }]
      : []),
    { label: 'Copy id', Icon: Copy, run: () => copy(record.id) }
  ]
  return (
    <div className="my-1 inline-flex flex-col gap-1 rounded-md bg-slate-800/60 px-3 py-2 font-mono text-xs text-slate-300">
      <span>Name: {record.name}</span>
      <span>Id: {record.id}</span>
      <div className="flex gap-1 pt-1">
        {actions.map(({ label, Icon, run }) => (
          <button
            key={label}
            type="button"
            onClick={run}
            title={label}
            aria-label={label}
            className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-white"
          >
            <Icon className="size-3.5" />
          </button>
        ))}
      </div>
      <span role="status">{message}</span>
    </div>
  )
}
