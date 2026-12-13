import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Field, TextInput } from '@/components/ui/Field'
import { resetDataverse } from '@/lib/dataverse'
import { useSession } from '@/store/session'
import { prepareSignIn } from './auth'
import type { SignInResult } from '@shared/ipc'

export function BrowserAuth() {
  const [org, setOrg] = useState('')
  const [appId, setAppId] = useState('')
  const [tenant, setTenant] = useState('')
  const [signIn, setSignIn] = useState<(() => Promise<SignInResult>) | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (!signIn) {
        const prepared = await prepareSignIn(org, appId.trim(), tenant.trim())
        setSignIn(() => prepared)
        return
      }
      const result = await signIn()
      resetDataverse()
      useSession.getState().setSession(result)
      await navigate('/home', { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign-in failed.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mx-auto max-w-xl space-y-5 p-8">
      <h1 className="text-xl font-semibold">Utilities365 browser sign-in</h1>
      <p className="text-sm">Sign in with a delegated Dataverse user account. Register this app as a single-page application.</p>
      {error && <Alert tone="error" title="Could not connect">{error}</Alert>}
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <Field label="Dataverse environment URL" required>
          {(id) => <TextInput id={id} value={org} onChange={(event) => { setOrg(event.target.value); setSignIn(null) }} disabled={busy} required />}
        </Field>
        <Field label="Application (client) ID" required>
          {(id) => <TextInput id={id} value={appId} onChange={(event) => { setAppId(event.target.value); setSignIn(null) }} disabled={busy} required />}
        </Field>
        <Field label="Tenant ID" required>
          {(id) => <TextInput id={id} value={tenant} onChange={(event) => { setTenant(event.target.value); setSignIn(null) }} disabled={busy} required />}
        </Field>
        <Button type="submit" loading={busy} disabled={busy}>{signIn ? 'Sign in' : 'Continue'}</Button>
      </form>
    </div>
  )
}
