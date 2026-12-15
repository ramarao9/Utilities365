import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field, Select, TextInput, inputClass } from '@/components/ui/Field'
import { TerminalOutput } from '@/components/cli/TerminalOutput'
import { CliResponseType } from '@/domain/interfaces/CliResponse'
import { retrieveAttributes, retrieveEntity } from '@/lib/dataverse'
import { countFetchRows, downloadFetchRows, exportFetchRows } from '@/lib/fetchAll'
import { fetchPreview } from '@/lib/fetchPreview'
import { addColumn, addCondition, addRelationship, fetchTargets, type Relationship } from './guidedFetch'

type Preview = Awaited<ReturnType<typeof fetchPreview>>
type Metadata = { target: string; base: string; attributes: string[]; relationships: Relationship[] }

export function FetchPage() {
  const [xml, setXml] = useState('<fetch>\n  <entity name="account">\n    <attribute name="name" />\n  </entity>\n</fetch>')
  const [target, setTarget] = useState('')
  const [targets, setTargets] = useState<{ key: string; name: string }[]>([])
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [column, setColumn] = useState('')
  const [operator, setOperator] = useState('eq')
  const [value, setValue] = useState('')
  const [relationship, setRelationship] = useState('')
  const [busy, setBusy] = useState(false)
  const [cancelable, setCancelable] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [view, setView] = useState<'table' | 'json'>('table')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const loadMetadata = async () => {
    setError('')
    setMetadata(null)
    setBusy(true)
    try {
      const current = fetchTargets(xml)
      const selected = current.find((item) => item.key === target) ?? current[0]
      const [attributes, relations] = await Promise.all([
        retrieveAttributes(`LogicalName='${selected.name}'`, undefined, ['LogicalName', 'IsValidForRead']),
        retrieveEntity(
          `LogicalName='${current[0].name}'`,
          ['LogicalName'],
          [{ property: 'ManyToOneRelationships' }, { property: 'OneToManyRelationships' }]
        )
      ])
      const data = relations as { ManyToOneRelationships?: Relationship[]; OneToManyRelationships?: Relationship[] }
      const names = (attributes.value as { LogicalName?: string; IsValidForRead?: boolean }[])
        .filter((attribute) => attribute.LogicalName && attribute.IsValidForRead !== false)
        .map((attribute) => attribute.LogicalName!)
        .sort()
      const relationships = [...(data.ManyToOneRelationships ?? []), ...(data.OneToManyRelationships ?? [])]
      setTargets(current)
      setTarget(selected.key)
      setMetadata({ target: selected.name, base: current[0].name, attributes: names, relationships })
      setColumn(names[0] ?? '')
      setRelationship(relationships[0]?.SchemaName ?? '')
      setMessage(`Metadata loaded for ${selected.name}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Metadata could not be loaded.')
    } finally {
      setBusy(false)
    }
  }

  const edit = (operation: (current: Metadata) => string) => {
    try {
      if (!metadata) throw new Error('Load metadata first.')
      const current = fetchTargets(xml)
      if (current[0].name !== metadata.base || current.find((item) => item.key === target)?.name !== metadata.target) {
        throw new Error('The query changed. Reload metadata before making guided edits.')
      }
      setXml(operation(metadata))
      setPreview(null)
      setError('')
      setMessage('XML updated. Review it before running.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not edit FetchXML.')
    }
  }

  const run = async (action: 'preview' | 'count' | 'json' | 'csv') => {
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setCancelable(true)
    setProgress(null)
    setError('')
    setMessage('')
    try {
      if (action === 'preview') {
        const result = await fetchPreview(xml, controller.signal)
        if (controller.signal.aborted) throw new DOMException('Fetch cancelled.', 'AbortError')
        setPreview(result)
        setMessage(`Preview: ${result.data.length} rows returned. This is not a full count.`)
      } else {
        const options = { signal: controller.signal, onProgress: setProgress }
        if (action === 'count') {
          const count = await countFetchRows(xml, options)
          setMessage(`Complete result-row count: ${count}. Live changes during paging may affect this result.`)
        } else {
          const rows = await exportFetchRows(xml, options)
          downloadFetchRows(rows, action)
          setMessage(`Prepared ${rows.length} rows; download requested. Live changes during paging may affect this result.`)
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fetch operation failed.')
    } finally {
      abort.current = null
      setBusy(false)
      setCancelable(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-8">
      <header>
        <h1 className="text-xl font-semibold">FetchXML</h1>
        <p className="text-sm text-slate-500">
          Paste and edit FetchXML, preview a page, or explicitly count or export all matching rows.
        </p>
      </header>
      <Field label="FetchXML">
        {(id) => (
          <textarea
            id={id}
            rows={10}
            value={xml}
            disabled={busy}
            onChange={(event) => {
              setXml(event.target.value)
              setPreview(null)
            }}
            className={`${inputClass} font-mono`}
            spellCheck={false}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void run('preview')}>
          Run preview
        </Button>
        <Button disabled={busy} variant="secondary" onClick={() => void run('count')}>
          Count all
        </Button>
        <Button disabled={busy} variant="secondary" onClick={() => void run('json')}>
          Export JSON
        </Button>
        <Button disabled={busy} variant="secondary" onClick={() => void run('csv')}>
          Export CSV
        </Button>
        {busy && cancelable && (
          <Button variant="danger" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        )}
      </div>
      {progress !== null && busy && <p role="status">Processed {progress} rows…</p>}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <details className="rounded-lg p-4 ring-1 ring-slate-300 dark:ring-slate-700">
        <summary className="cursor-pointer font-medium">Guided XML additions</summary>
        <fieldset disabled={busy}>
          <p className="my-2 text-sm text-slate-500">
            Load metadata, then add columns, conditions, or a base-table relationship. Existing XML is preserved; review changes.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Column/filter target">
              {(id) => (
                <Select
                  id={id}
                  value={target}
                  onChange={(event) => {
                    setTarget(event.target.value)
                    setMetadata(null)
                  }}
                >
                  <option value="">Base table</option>
                  {targets
                    .filter((item) => item.key)
                    .map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.key} ({item.name})
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <div className="flex items-end">
              <Button disabled={busy} variant="secondary" onClick={() => void loadMetadata()}>
                Load metadata
              </Button>
            </div>
            {metadata && (
              <>
                <Field label="Column">
                  {(id) => (
                    <Select id={id} value={column} onChange={(event) => setColumn(event.target.value)}>
                      {metadata.attributes.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </Select>
                  )}
                </Field>
                <div className="flex items-end">
                  <Button disabled={!column} variant="secondary" onClick={() => edit(() => addColumn(xml, target, column))}>
                    Add column
                  </Button>
                </div>
                <Field label="Filter operator">
                  {(id) => (
                    <Select id={id} value={operator} onChange={(event) => setOperator(event.target.value)}>
                      <option value="eq">equals</option>
                      <option value="ne">not equal</option>
                      <option value="like">like</option>
                      <option value="null">is null</option>
                      <option value="not-null">is not null</option>
                    </Select>
                  )}
                </Field>
                <Field label="Filter value">
                  {(id) => (
                    <TextInput
                      id={id}
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                      disabled={operator === 'null' || operator === 'not-null'}
                    />
                  )}
                </Field>
                <div>
                  <Button
                    disabled={!column}
                    variant="secondary"
                    onClick={() => edit(() => addCondition(xml, target, column, operator, value))}
                  >
                    Add filter
                  </Button>
                </div>
                <div />
                <Field label="Base table relationship">
                  {(id) => (
                    <Select id={id} value={relationship} onChange={(event) => setRelationship(event.target.value)}>
                      {metadata.relationships.map((item) => (
                        <option key={item.SchemaName} value={item.SchemaName}>
                          {item.SchemaName}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <div className="flex items-end">
                  <Button
                    disabled={!relationship}
                    variant="secondary"
                    onClick={() =>
                      edit((current) => {
                        const found = current.relationships.find((item) => item.SchemaName === relationship)
                        if (!found) throw new Error('Relationship is no longer available.')
                        return addRelationship(xml, found)
                      })
                    }
                  >
                    Add related table
                  </Button>
                </div>
              </>
            )}
          </div>
        </fieldset>
      </details>
      {preview && (
        <section>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setView('table')}>
              Table
            </Button>
            <Button variant="secondary" onClick={() => setView('json')}>
              JSON
            </Button>
          </div>
          {view === 'table' ? (
            <div className="mt-2 rounded bg-slate-950 p-3">
              <TerminalOutput
                output={{ type: CliResponseType.Table, response: preview, message: 'Preview only.', success: true }}
              />
            </div>
          ) : (
            <pre className="mt-2 max-h-96 overflow-auto rounded bg-slate-950 p-3 text-xs text-slate-100">
              {JSON.stringify(preview.data, null, 2)}
            </pre>
          )}
        </section>
      )}
    </div>
  )
}
