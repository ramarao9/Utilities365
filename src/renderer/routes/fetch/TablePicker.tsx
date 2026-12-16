import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { inputClass } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import type { TableInfo } from './friendlyNames'

interface TablePickerProps {
  id: string
  tables: TableInfo[] | null
  /** Label of the query's current base table. */
  current: string
  disabled?: boolean
  onPick: (table: TableInfo) => void
}

/**
 * Searchable table combobox. Opening it lists every table; typing filters on display and logical name.
 * (A `<datalist>` filtered by the pre-filled current table, hiding the rest of the list.)
 */
export function TablePicker({ id, tables, current, disabled, onPick }: TablePickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const optionRefs = useRef(new Map<number, HTMLLIElement>())
  const listId = `${id}-tables`

  const options = useMemo(() => {
    if (!tables) return []
    const needle = query?.trim().toLowerCase()
    if (!needle) return tables
    return tables.filter((item) => item.label.toLowerCase().includes(needle) || item.logicalName.toLowerCase().includes(needle))
  }, [tables, query])

  useEffect(() => {
    if (open) optionRefs.current.get(active)?.scrollIntoView?.({ block: 'nearest' })
  }, [active, open])

  const close = () => {
    setOpen(false)
    setQuery(null)
  }
  const pick = (table: TableInfo) => {
    close()
    onPick(table)
  }
  const exact = (value: string) => {
    const trimmed = value.trim()
    return tables?.find((item) => item.label === trimmed || item.logicalName === trimmed.toLowerCase())
  }
  const openList = () => {
    if (disabled || !tables) return
    setOpen(true)
    const index = tables.findIndex((item) => item.label === current)
    setActive(index >= 0 ? index : 0)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        if (!open) openList()
        else setActive((index) => Math.min(index + 1, options.length - 1))
        break
      case 'ArrowUp':
        setActive((index) => Math.max(index - 1, 0))
        break
      case 'Enter': {
        const match = (open ? options[active] : undefined) ?? (query !== null ? exact(query) : undefined)
        if (match) pick(match)
        break
      }
      case 'Escape':
        if (!open && query === null) return
        close()
        break
      default:
        return
    }
    event.preventDefault()
  }

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        value={query ?? current}
        placeholder={tables ? 'Search tables…' : 'Loading tables…'}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled || !tables}
        onFocus={(event) => {
          event.target.select()
          openList()
        }}
        onClick={openList}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          const match = query !== null ? exact(query) : undefined
          close()
          if (match && match.label !== current) onPick(match)
        }}
        className={cn(inputClass, 'pr-8')}
      />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-slate-400"
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Tables"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md bg-white py-1 text-sm shadow-lg ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700"
        >
          {options.length === 0 && <li className="px-3 py-2 text-slate-500 dark:text-slate-400">No matching tables</li>}
          {options.map((item, index) => (
            <li
              key={item.logicalName}
              id={`${listId}-${index}`}
              ref={(element) => {
                if (element) optionRefs.current.set(index, element)
                else optionRefs.current.delete(index)
              }}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(item)}
              className={cn(
                'cursor-pointer px-3 py-1.5',
                index === active && 'bg-brand-50 text-brand-700 dark:bg-slate-700 dark:text-white',
                item.label === current && 'font-semibold'
              )}
            >
              {item.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
