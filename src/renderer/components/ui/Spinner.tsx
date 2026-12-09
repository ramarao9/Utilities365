import { LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/cn'

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <LoaderCircle aria-hidden className={cn('size-5 animate-spin text-current', className)} />
      {label ? (
        <span className="text-sm text-slate-500 dark:text-slate-400">{label}</span>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </span>
  )
}
