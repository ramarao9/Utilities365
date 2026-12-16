import type { ReactNode } from 'react'
import { BookOpen, Bug, ExternalLink, FileCode, Search, Terminal } from 'lucide-react'
import { Link } from 'react-router'
import { useSession } from '@/store/session'

const docs = [
  { label: 'Overview', url: 'https://github.com/ramarao9/Utilities365/' },
  { label: 'CLI', url: 'https://github.com/ramarao9/Utilities365/wiki/CLI' },
  { label: 'GUID Search', url: 'https://github.com/ramarao9/Utilities365/wiki/Guid-Search' }
]

const open = (url: string) => void window.u365.shell.openExternal(url)

export function HomePage() {
  const { connection, user } = useSession()

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to Utilities365</h1>
        {connection && (
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Connected to{' '}
            <span className="font-medium text-slate-700 dark:text-slate-300">{new URL(connection.orgUrl).hostname}</span>
            {user && (
              <>
                {' '}
                as <span className="font-medium text-slate-700 dark:text-slate-300">{user.name ?? user.username}</span>
              </>
            )}
          </p>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Tile
          to="/cli"
          Icon={Terminal}
          title="CLI"
          text="Query, create, update and open records and metadata with a command line."
        />
        <Tile
          to="/guid-search"
          Icon={Search}
          title="GUID Search"
          text="Find which table a record id belongs to across your environment."
        />
        <Tile to="/fetch" Icon={FileCode} title="Query Studio" text="Build, preview and export FetchXML queries." />
      </section>

      <section className="grid gap-6 sm:grid-cols-2">
        <div>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <BookOpen className="size-4" /> Documentation
          </h2>
          <ul className="space-y-1">
            {docs.map((d) => (
              <li key={d.url}>
                <LinkButton onClick={() => open(d.url)}>{d.label}</LinkButton>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Bug className="size-4" /> Other
          </h2>
          <LinkButton onClick={() => open('https://github.com/ramarao9/Utilities365/issues')}>Report an issue</LinkButton>
        </div>
      </section>
    </div>
  )
}

function Tile({ to, Icon, title, text }: { to: string; Icon: typeof Terminal; title: string; text: string }) {
  return (
    <Link
      to={to}
      className="group rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200 transition hover:ring-brand-500 dark:bg-slate-900 dark:ring-slate-800"
    >
      <Icon className="size-5 text-brand-600" />
      <h3 className="mt-3 font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{text}</p>
    </Link>
  )
}

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline dark:text-brand-500"
    >
      {children}
      <ExternalLink className="size-3" />
    </button>
  )
}
