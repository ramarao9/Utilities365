import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronRight, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Field, Select, TextInput } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { editableFields, isRemovable, samePath, type FetchNode } from './fetchTreeModel'
import { operatorKind, operatorLabel } from './operators'

type Labels = {
  /** Table name for display (respects the friendly/logical toggle). */
  table: (logicalName: string) => string
  /** Column name for display within a table (respects the friendly/logical toggle). */
  column: (table: string, column: string) => string
}

interface FetchTreeProps {
  tree: FetchNode | null
  error?: string
  selected: number[] | null
  disabled?: boolean
  labels: Labels
  onSelect: (node: FetchNode) => void
  /** `summary` names the element for status messages, e.g. `column "Account Name"`. */
  onRemove: (node: FetchNode, summary: string) => void
  onUpdate: (node: FetchNode, changes: Record<string, string>, summary: string) => void
}

type Row = { node: FetchNode; depth: number; table: string; parent: number[] | null }

const keyOf = (path: number[]) => path.join('.')

function describe(node: FetchNode, table: string, labels: Labels): string {
  const a = node.attributes
  switch (node.tag) {
    case 'fetch': {
      const parts = [a.top && `top ${a.top}`, a.count && `count ${a.count}`, a.distinct === 'true' && 'distinct']
      return ['Query', ...parts.filter(Boolean)].join(' · ')
    }
    case 'entity':
      return labels.table(a.name ?? '')
    case 'link-entity':
      return `${labels.table(a.name ?? '')}${a.alias ? ` (${a.alias})` : ''} · ${a['link-type'] || 'inner'}`
    case 'attribute':
      return `${labels.column(table, a.name ?? '')}${a.alias ? ` as ${a.alias}` : ''}`
    case 'all-attributes':
      return 'All columns'
    case 'order':
      return `${a.alias ?? labels.column(a.entityname ? '' : table, a.attribute ?? '')} ${a.descending === 'true' ? '↓' : '↑'}`
    case 'filter':
      return `Filter (${(a.type || 'and').toUpperCase()})`
    case 'condition': {
      const column = labels.column(a.entityname ? '' : table, a.attribute ?? '')
      const listed = node.children.filter((child) => child.tag === 'value').length
      const value = a.value !== undefined ? ` "${a.value}"` : listed ? ` (${listed} value${listed === 1 ? '' : 's'})` : ''
      return `${a.entityname ? `${a.entityname}.` : ''}${column} ${operatorLabel(a.operator)}${value}`
    }
    default:
      return Object.values(a)[0] ?? ''
  }
}

const nouns: Record<string, string> = {
  fetch: 'query',
  entity: 'table',
  'link-entity': 'related table',
  attribute: 'column',
  'all-attributes': 'all columns',
  order: 'sort',
  filter: 'filter',
  condition: 'condition'
}

/** Names an element for status messages: `column "Account Name"`. */
export function summarize(node: FetchNode, table: string, labels: Labels): string {
  const noun = nouns[node.tag] ?? node.tag
  if (node.tag === 'all-attributes') return noun
  const text = describe(node, table, labels)
  return text ? `${noun} "${text}"` : noun
}

/** Expandable tree of the FetchXML elements. Selecting a node opens an inline editor for its allow-listed attributes. */
export function FetchTree({ tree, error, selected, disabled, labels, onSelect, onRemove, onUpdate }: FetchTreeProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [focused, setFocused] = useState<string>('')
  const refs = useRef(new Map<string, HTMLDivElement>())

  const rows = useMemo(() => {
    const result: Row[] = []
    const walk = (node: FetchNode, depth: number, table: string, parent: number[] | null) => {
      const scope = node.tag === 'entity' || node.tag === 'link-entity' ? (node.attributes.name ?? table) : table
      result.push({ node, depth, table: scope, parent })
      if (!collapsed.has(keyOf(node.path))) for (const child of node.children) walk(child, depth + 1, scope, node.path)
    }
    if (tree) walk(tree, 0, '', null)
    return result
  }, [tree, collapsed])

  const tableOf = (node: FetchNode) => rows.find((row) => row.node === node)?.table ?? ''
  const remove = (node: FetchNode) => onRemove(node, summarize(node, tableOf(node), labels))
  const update = (node: FetchNode, changes: Record<string, string>) =>
    onUpdate(node, changes, summarize({ ...node, attributes: { ...node.attributes, ...changes } }, tableOf(node), labels))

  const selectedNode = selected ? rows.find((row) => samePath(row.node.path, selected))?.node : undefined
  const activeKey = rows.some((row) => keyOf(row.node.path) === focused)
    ? focused
    : selected && rows.some((row) => samePath(row.node.path, selected))
      ? keyOf(selected)
      : rows[0]
        ? keyOf(rows[0].node.path)
        : ''

  const toggle = (path: number[]) =>
    setCollapsed((previous) => {
      const next = new Set(previous)
      const key = keyOf(path)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const focusRow = (index: number) => {
    const row = rows[index]
    if (!row) return
    const key = keyOf(row.node.path)
    setFocused(key)
    refs.current.get(key)?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    const { node, parent } = rows[index]
    const expandable = node.children.length > 0
    const isCollapsed = collapsed.has(keyOf(node.path))
    switch (event.key) {
      case 'ArrowDown':
        focusRow(index + 1)
        break
      case 'ArrowUp':
        focusRow(index - 1)
        break
      case 'Home':
        focusRow(0)
        break
      case 'End':
        focusRow(rows.length - 1)
        break
      case 'ArrowRight':
        if (expandable && isCollapsed) toggle(node.path)
        else if (expandable) focusRow(index + 1)
        break
      case 'ArrowLeft':
        if (expandable && !isCollapsed) toggle(node.path)
        else if (parent) focusRow(rows.findIndex((row) => samePath(row.node.path, parent)))
        break
      case 'Enter':
      case ' ':
        if (!disabled) onSelect(node)
        break
      case 'Delete':
      case 'Backspace':
        if (!disabled && isRemovable(node)) remove(node)
        break
      default:
        return
    }
    event.preventDefault()
  }

  if (!tree) {
    return (
      <div role="status" className="text-xs text-slate-500 dark:text-slate-400">
        <p>Fix the XML to see the structure.</p>
        {error && <p className="mt-1 text-red-600 dark:text-red-400">{error}</p>}
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div
        role="tree"
        aria-label="FetchXML structure"
        className="min-h-0 flex-1 overflow-auto rounded-md py-1 ring-1 ring-slate-200 dark:ring-slate-700"
      >
        {rows.map((row, index) => {
          const { node, depth, table } = row
          const key = keyOf(node.path)
          const expandable = node.children.length > 0
          const isSelected = !!selected && samePath(node.path, selected)
          const text = describe(node, table, labels)
          return (
            <div
              key={key}
              ref={(element) => {
                if (element) refs.current.set(key, element)
                else refs.current.delete(key)
              }}
              role="treeitem"
              aria-level={depth + 1}
              aria-selected={isSelected}
              aria-expanded={expandable ? !collapsed.has(key) : undefined}
              aria-label={`${node.tag} ${text}`}
              tabIndex={key === activeKey ? 0 : -1}
              onFocus={() => setFocused(key)}
              onClick={() => !disabled && onSelect(node)}
              onKeyDown={(event) => onKeyDown(event, index)}
              style={{ paddingLeft: `${depth * 0.9 + 0.25}rem` }}
              className={cn(
                'group flex cursor-pointer items-center gap-1 py-0.5 pr-1 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500',
                isSelected
                  ? 'bg-brand-50 text-brand-800 dark:bg-brand-500/20 dark:text-brand-100'
                  : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60'
              )}
            >
              <span
                aria-hidden
                onClick={(event) => {
                  if (!expandable) return
                  event.stopPropagation()
                  toggle(node.path)
                }}
                className="flex size-4 shrink-0 items-center justify-center text-slate-400"
              >
                {expandable &&
                  (collapsed.has(key) ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />)}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-slate-400 dark:text-slate-500">{node.tag}</span>
              <span className="min-w-0 flex-1 truncate" title={text}>
                {text}
              </span>
              {isRemovable(node) && (
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={disabled}
                  aria-label={`Remove ${node.tag} ${text}`}
                  title="Remove"
                  onClick={(event) => {
                    event.stopPropagation()
                    remove(node)
                  }}
                  className="rounded p-0.5 text-slate-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 disabled:hidden dark:hover:bg-red-500/10"
                >
                  <Trash2 aria-hidden className="size-3.5" />
                </button>
              )}
            </div>
          )
        })}
      </div>
      {selectedNode && (
        <NodeEditor
          key={`${keyOf(selectedNode.path)}|${JSON.stringify(selectedNode.attributes)}`}
          node={selectedNode}
          disabled={disabled}
          onApply={(changes) => update(selectedNode, changes)}
          onRemove={() => remove(selectedNode)}
        />
      )}
    </div>
  )
}

function NodeEditor({
  node,
  disabled,
  onApply,
  onRemove
}: {
  node: FetchNode
  disabled?: boolean
  onApply: (changes: Record<string, string>) => void
  onRemove: () => void
}) {
  const fields = editableFields[node.tag] ?? []
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.name, node.attributes[field.name] ?? '']))
  )
  const changes = Object.fromEntries(
    fields
      .filter((field) => (node.attributes[field.name] ?? '') !== draft[field.name])
      .map((field) => [field.name, draft[field.name]])
  )
  const noValue = node.tag === 'condition' && operatorKind(draft.operator) === 'none'

  return (
    <form
      aria-label={`Edit ${node.tag}`}
      className="shrink-0 space-y-2 rounded-md bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-slate-800/50 dark:ring-slate-700"
      onSubmit={(event) => {
        event.preventDefault()
        if (Object.keys(changes).length) onApply(changes)
      }}
    >
      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">&lt;{node.tag}&gt;</p>
      {fields.length === 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {node.tag === 'entity' ? 'Use the Table picker to change the base table.' : 'Edit this element in the XML.'}
        </p>
      )}
      {fields.map((field) => (
        <Field key={field.name} label={field.name}>
          {(id) =>
            field.kind === 'choice' ? (
              <Select
                id={id}
                value={draft[field.name]}
                disabled={disabled}
                onChange={(event) => setDraft((previous) => ({ ...previous, [field.name]: event.target.value }))}
              >
                {field.choices!.map((choice) => (
                  <option key={choice} value={choice}>
                    {field.name === 'operator' ? operatorLabel(choice) : choice || '(not set)'}
                  </option>
                ))}
              </Select>
            ) : (
              <TextInput
                id={id}
                value={draft[field.name]}
                disabled={disabled || (field.name === 'value' && noValue)}
                spellCheck={false}
                className="font-mono text-xs"
                onChange={(event) => setDraft((previous) => ({ ...previous, [field.name]: event.target.value }))}
              />
            )
          }
        </Field>
      ))}
      <div className="flex gap-2 pt-1">
        {fields.length > 0 && (
          <Button type="submit" size="sm" disabled={disabled || Object.keys(changes).length === 0}>
            Apply changes
          </Button>
        )}
        {isRemovable(node) && (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={onRemove}>
            Remove
          </Button>
        )}
      </div>
    </form>
  )
}
