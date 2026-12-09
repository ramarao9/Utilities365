import { useEffect, useRef } from 'react'
import type { CLIVerb } from '@/domain/interfaces/CliIntelliSense'
import { cn } from '@/lib/cn'

export interface VerbGroup {
  name: string
  verbs: CLIVerb[]
}

/** Groups verbs by `group`, ordered by `groupNumber`, preserving verb order within a group. */
export function groupVerbs(verbs: CLIVerb[]): VerbGroup[] {
  const groups = new Map<string, { order: number; verbs: CLIVerb[] }>()
  for (const verb of verbs) {
    const name = verb.group ?? 'Default'
    const g = groups.get(name) ?? { order: verb.groupNumber ?? 0, verbs: [] }
    g.verbs.push(verb)
    groups.set(name, g)
  }
  return [...groups.entries()].sort((a, b) => a[1].order - b[1].order).map(([name, g]) => ({ name, verbs: g.verbs }))
}

interface Props {
  groups: VerbGroup[]
  /** Index into the flattened, displayed order. -1 = nothing highlighted. */
  activeIndex: number
  left: number
  onPick(verb: CLIVerb): void
}

export function IntelliSenseMenu({ groups, activeIndex, left, onPick }: Props) {
  const activeRef = useRef<HTMLLIElement | null>(null)
  useEffect(() => activeRef.current?.scrollIntoView({ block: 'nearest' }), [activeIndex])

  const showHeaders = !(groups.length === 1 && groups[0].name === 'Default')
  // Index of each group's first verb in the flattened (keyboard) order.
  const offsets = groups.map((_, gi) => groups.slice(0, gi).reduce((n, g) => n + g.verbs.length, 0))

  return (
    <div
      role="listbox"
      className="absolute top-full z-20 mt-1 max-h-72 w-96 max-w-[90vw] overflow-auto rounded-md bg-slate-800 py-1 text-[13px] shadow-xl ring-1 ring-slate-700"
      style={{ left }}
    >
      {groups.map((group, gi) => (
        <div key={group.name}>
          {showHeaders && (
            <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{group.name}</div>
          )}
          <ul>
            {group.verbs.map((verb, vi) => {
              const active = offsets[gi] + vi === activeIndex
              return (
                <li
                  key={`${group.name}_${verb.text ?? ''}_${verb.name}`}
                  ref={active ? activeRef : undefined}
                  role="option"
                  aria-selected={active}
                  // mousedown keeps focus in the input
                  onMouseDown={(e) => {
                    e.preventDefault()
                    onPick(verb)
                  }}
                  className={cn(
                    'flex cursor-pointer items-baseline justify-between gap-3 px-3 py-1 font-mono',
                    active ? 'bg-brand-600 text-white' : 'text-slate-200 hover:bg-slate-700'
                  )}
                >
                  <span className="truncate">{verb.name}</span>
                  {verb.description && (
                    <span className={cn('truncate font-sans text-xs', active ? 'text-brand-100' : 'text-slate-500')}>
                      {verb.description}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}
