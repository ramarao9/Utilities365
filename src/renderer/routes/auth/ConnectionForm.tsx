import { useState, type FormEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import type { AuthType, ConnectionSummary, NewConnectionInput } from '@shared/ipc'
import { Button } from '@/components/ui/Button'
import { Checkbox, Field, TextInput } from '@/components/ui/Field'
import { cn } from '@/lib/cn'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface Props {
  initial?: ConnectionSummary
  busy: boolean
  onSubmit(input: NewConnectionInput): void
  onCancel?: () => void
}

type Errors = Partial<Record<'name' | 'orgUrl' | 'appId' | 'clientSecret', string>>

export function ConnectionForm({ initial, busy, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? '')
  const [orgUrl, setOrgUrl] = useState(initial?.orgUrl ?? '')
  const [authType, setAuthType] = useState<AuthType>(initial?.authType ?? 'interactive')
  const [appId, setAppId] = useState(initial?.appId ?? '')
  const [tenant, setTenant] = useState(initial?.tenant ?? '')
  const [clientSecret, setClientSecret] = useState('')
  const [remember, setRemember] = useState(initial?.remember ?? true)
  const [showHelp, setShowHelp] = useState(!initial)
  const [errors, setErrors] = useState<Errors>({})

  const keepsSecret = Boolean(initial?.hasSecret && initial.authType === 'clientCredentials')

  const validate = (): Errors => {
    const e: Errors = {}
    if (!name.trim()) e.name = 'Enter a name.'
    try {
      const u = new URL(orgUrl.trim())
      if (u.protocol !== 'https:') e.orgUrl = 'Use an https:// URL.'
    } catch {
      e.orgUrl = 'Enter the environment URL, e.g. https://contoso.crm.dynamics.com'
    }
    if (!GUID.test(appId.trim())) e.appId = 'Enter the Application (client) ID GUID.'
    if (authType === 'clientCredentials' && !clientSecret && !keepsSecret) e.clientSecret = 'Enter the client secret.'
    return e
  }

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length) return
    onSubmit({
      id: initial?.id,
      name: name.trim(),
      orgUrl: orgUrl.trim(),
      authType,
      appId: appId.trim(),
      tenant: tenant.trim() || undefined,
      clientSecret: authType === 'clientCredentials' && clientSecret ? clientSecret : undefined,
      remember
    })
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-5 rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
    >
      <h2 className="text-base font-semibold">{initial ? `Edit “${initial.name}”` : 'New connection'}</h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name}>
          {(id) => (
            <TextInput id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Contoso Dev" autoFocus />
          )}
        </Field>
        <Field label="Org URL" required error={errors.orgUrl}>
          {(id) => (
            <TextInput
              id={id}
              value={orgUrl}
              onChange={(e) => setOrgUrl(e.target.value)}
              placeholder="https://contoso.crm.dynamics.com"
              inputMode="url"
            />
          )}
        </Field>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">Authentication</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ['interactive', 'Sign in as a user', 'Opens your browser. Supports MFA, passkeys and Conditional Access.'],
              ['clientCredentials', 'Application (client secret)', 'Server-to-server as an application user.']
            ] as const
          ).map(([value, title, desc]) => (
            <label
              key={value}
              className={cn(
                'cursor-pointer rounded-lg p-3 ring-1 transition-colors',
                authType === value
                  ? 'bg-brand-50 ring-2 ring-brand-500 dark:bg-brand-500/10'
                  : 'ring-slate-200 hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800'
              )}
            >
              <input
                type="radio"
                name="authType"
                value={value}
                checked={authType === value}
                onChange={() => setAuthType(value)}
                className="sr-only"
              />
              <span className="block text-sm font-medium">{title}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{desc}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Application (client) ID" required error={errors.appId}>
          {(id) => (
            <TextInput
              id={id}
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              className="font-mono"
              spellCheck={false}
            />
          )}
        </Field>
        <Field label="Tenant (optional)" hint="Tenant ID or domain. Discovered from the org when empty.">
          {(id) => (
            <TextInput
              id={id}
              value={tenant}
              onChange={(e) => setTenant(e.target.value)}
              placeholder="contoso.onmicrosoft.com"
              spellCheck={false}
            />
          )}
        </Field>
      </div>

      {authType === 'clientCredentials' && (
        <Field
          label="Client secret"
          required={!keepsSecret}
          error={errors.clientSecret}
          hint={
            keepsSecret ? 'Leave empty to keep the saved secret.' : 'Encrypted with your OS keychain if saved. Never shown again.'
          }
        >
          {(id) => (
            <TextInput
              id={id}
              type="password"
              autoComplete="off"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder={keepsSecret ? '••••••••' : ''}
            />
          )}
        </Field>
      )}

      <Checkbox
        label="Remember this connection on this device"
        description="Saves the connection, an encrypted sign-in cache and (for applications) the encrypted client secret."
        checked={remember}
        onChange={(e) => setRemember(e.target.checked)}
      />

      <div className="rounded-lg bg-slate-50 text-sm ring-1 ring-slate-200 dark:bg-slate-800/50 dark:ring-slate-700">
        <button
          type="button"
          onClick={() => setShowHelp((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-2.5 font-medium"
          aria-expanded={showHelp}
        >
          How do I register an app in Entra ID?
          <ChevronDown className={cn('size-4 transition-transform', showHelp && 'rotate-180')} />
        </button>
        {showHelp && (
          <ol className="list-decimal space-y-1.5 px-4 pb-4 pl-8 text-slate-600 dark:text-slate-300">
            <li>
              In the Entra admin center go to <b>App registrations → New registration</b>.
            </li>
            {authType === 'interactive' ? (
              <>
                <li>
                  Under <b>Redirect URI</b> choose <b>Public client/native (mobile &amp; desktop)</b> and enter{' '}
                  <code className="rounded bg-slate-200 px-1 font-mono text-xs dark:bg-slate-700">http://localhost</code>.
                </li>
                <li>
                  Under <b>API permissions</b> add <b>Dynamics CRM → user_impersonation</b> (delegated).
                </li>
              </>
            ) : (
              <>
                <li>
                  Under <b>Certificates &amp; secrets</b> create a client secret and copy its value.
                </li>
                <li>
                  In the Power Platform admin center add an <b>Application user</b> for this app to the environment and assign it
                  a security role.
                </li>
              </>
            )}
            <li>
              Copy the <b>Application (client) ID</b> into this form.
            </li>
          </ol>
        )}
      </div>

      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={busy}>
          {initial ? 'Save & connect' : 'Connect'}
        </Button>
      </div>
    </form>
  )
}
