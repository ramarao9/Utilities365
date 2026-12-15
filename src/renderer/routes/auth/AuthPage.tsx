import { useState } from 'react'
import { useLoaderData, useNavigate, useRevalidator } from 'react-router'
import { Building2, KeyRound, Pencil, Plus, Trash2, UserRound } from 'lucide-react'
import type { ConnectionSummary, NewConnectionInput, SignInRequest } from '@shared/ipc'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { Field, TextInput } from '@/components/ui/Field'
import { resetDataverse, retrieveAll } from '@/lib/dataverse'
import { useSession } from '@/store/session'
import { ConnectionForm } from './ConnectionForm'

type Mode = { kind: 'list' } | { kind: 'new' } | { kind: 'edit'; connection: ConnectionSummary }

export const authLoader = (): Promise<ConnectionSummary[]> => window.u365.connections.list()

export function AuthPage() {
  const navigate = useNavigate()
  const setSession = useSession((s) => s.setSession)
  const connections = useLoaderData<typeof authLoader>()
  const revalidator = useRevalidator()
  const [mode, setMode] = useState<Mode>(connections.length ? { kind: 'list' } : { kind: 'new' })
  const [busy, setBusy] = useState<{ id?: string; interactive: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const filteredConnections = connections.filter((connection) =>
    [connection.name, connection.orgUrl, connection.username ?? ''].some((value) => value.toLowerCase().includes(query))
  )

  const signIn = async (request: SignInRequest, interactive: boolean) => {
    setError(null)
    setBusy({ id: 'connectionId' in request ? request.connectionId : undefined, interactive })
    try {
      const result = await window.u365.auth.signIn(request)
      resetDataverse()
      setSession(result)

      // App-only connections have no signed-in user; show the application user instead.
      if (!result.user) {
        const users = await retrieveAll(
          'systemusers',
          ['fullname', 'domainname'],
          `applicationid eq ${result.connection.appId}`
        ).catch(() => null)
        const appUser = users?.value?.[0] as { fullname?: string; domainname?: string } | undefined
        if (appUser)
          setSession({ ...result, user: { username: appUser.domainname ?? result.connection.appId, name: appUser.fullname } })
      }
      navigate('/home', { replace: true })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const submitForm = (input: NewConnectionInput) => signIn({ connection: input }, input.authType === 'interactive')

  const remove = async (c: ConnectionSummary) => {
    if (!confirm(`Remove the connection "${c.name}"? Its saved sign-in and secret will be deleted from this device.`)) return
    try {
      await window.u365.connections.remove(c.id)
      if (connections.length === 1) setMode({ kind: 'new' })
      await revalidator.revalidate()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="flex min-h-full items-start justify-center bg-gradient-to-b from-slate-100 to-slate-50 px-4 py-12 dark:from-slate-900 dark:to-slate-950">
      <div className="w-full max-w-2xl space-y-6">
        <header className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-brand-600 text-lg font-bold text-white">U</span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Utilities365</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Connect to a Dynamics 365 / Dataverse environment</p>
          </div>
        </header>

        {error && (
          <Alert tone="error" title="Could not connect" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}

        {busy?.interactive && (
          <div className="flex items-center justify-between gap-4 rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
            <Spinner label="Finish signing in in your browser…" />
            <Button variant="secondary" size="sm" onClick={() => window.u365.auth.cancel()}>
              Cancel
            </Button>
          </div>
        )}

        {mode.kind === 'list' && (
          <section className="rounded-xl bg-white shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold">Saved connections</h2>
              <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setMode({ kind: 'new' })} disabled={!!busy}>
                New connection
              </Button>
            </div>

            <div className="px-5 py-3">
              <Field label="Search saved connections">
                {(id) => (
                  <TextInput id={id} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
                )}
              </Field>
            </div>
            {filteredConnections.length === 0 && (
              <p role="status" className="px-5 pb-3 text-sm text-slate-500">No matching connections.</p>
            )}
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredConnections.map((c) => (
                <li key={c.id} className="flex items-center gap-4 px-5 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {c.authType === 'clientCredentials' ? <KeyRound className="size-4" /> : <UserRound className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{c.name}</p>
                    <p className="flex items-center gap-1 truncate text-xs text-slate-500 dark:text-slate-400">
                      <Building2 aria-hidden className="size-3" />
                      {new URL(c.orgUrl).hostname}
                      {c.username && <span className="truncate"> · {c.username}</span>}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    loading={busy?.id === c.id}
                    disabled={!!busy}
                    onClick={() => signIn({ connectionId: c.id }, c.authType === 'interactive')}
                  >
                    Connect
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Edit ${c.name}`}
                    disabled={!!busy}
                    onClick={() => setMode({ kind: 'edit', connection: c })}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Remove ${c.name}`} disabled={!!busy} onClick={() => remove(c)}>
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {mode.kind !== 'list' && (
          <ConnectionForm
            initial={mode.kind === 'edit' ? mode.connection : undefined}
            busy={!!busy}
            onCancel={connections.length > 0 ? () => setMode({ kind: 'list' }) : undefined}
            onSubmit={submitForm}
          />
        )}
      </div>
    </div>
  )
}
