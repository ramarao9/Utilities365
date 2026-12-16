import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

export interface ToastMessage {
  /** Changes for every new message so a repeated text restarts the timer. */
  id: number
  text: string
  /** Stays until dismissed (for results the user must not miss, such as a count). */
  sticky?: boolean
}

interface ToastProps {
  toast: ToastMessage | null
  onDismiss: () => void
  /** Milliseconds before a non-sticky toast hides itself. */
  duration?: number
}

/** Bottom-right status toast. Auto-dismisses unless sticky, paused while hovered or focused. */
export function Toast({ toast, onDismiss, duration = 6000 }: ToastProps) {
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (!toast || toast.sticky || paused) return
    const timer = setTimeout(onDismiss, duration)
    return () => clearTimeout(timer)
  }, [toast, paused, duration, onDismiss])

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col">
      {toast && (
        <div
          key={toast.id}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          className="pointer-events-auto flex items-start gap-3 rounded-lg bg-slate-900 px-4 py-3 text-sm text-slate-100 shadow-lg ring-1 ring-slate-700 dark:bg-slate-800"
        >
          <p className="flex-1">{toast.text}</p>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={onDismiss}
            className="-mr-1 rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-500"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}
