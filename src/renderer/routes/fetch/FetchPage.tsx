import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field, Select, TextInput, inputClass } from '@/components/ui/Field'
import { TerminalOutput } from '@/components/cli/TerminalOutput'
import { CliResponseType } from '@/domain/interfaces/CliResponse'
import { retrieveAttributes, retrieveEntity } from '@/lib/dataverse'
import { countFetchRows, downloadFetchRows, exportFetchRows } from '@/lib/fetchAll'
import { fetchEntityName, fetchPreview } from '@/lib/fetchPreview'
import { addColumn, addCondition, addRelationship, fetchTargets, type Relationship } from './guidedFetch'
import { formatFetchXml } from './formatFetchXml'
import { fetchFriendlyNames, fetchRelatedTableNames, friendlyTableName } from './friendlyNames'
import {
  executeStateTransition,
  prepareStateTransitionTargets,
  resolveStateTransitions,
  type StateTransitionAction,
  type StateTransitionCapability,
  type StateTransitionResult
} from './stateTransitions'
import { hasBaseIdProjection } from './selection'

type Preview = Awaited<ReturnType<typeof fetchPreview>>
type Metadata = { target: string; targetKey: string; base: string; attributes: string[]; relationships: Relationship[] }

export function FetchPage() {
  const [xml, setXml] = useState('<fetch>\n  <entity name="account">\n    <attribute name="name" />\n  </entity>\n</fetch>')
  const [target, setTarget] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  const [namesUnavailable, setNamesUnavailable] = useState(false)
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [metadataLoading, setMetadataLoading] = useState(false)
  const [metadataError, setMetadataError] = useState('')
  const [metadataRevision, setMetadataRevision] = useState(0)
  const [column, setColumn] = useState('')
  const [filterColumn, setFilterColumn] = useState('')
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
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [capability, setCapability] = useState<StateTransitionCapability | null>(null)
  const [bulkReport, setBulkReport] = useState<StateTransitionResult | null>(null)
  const [bulkProgress, setBulkProgress] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const targetInfo = useMemo(() => {
    try {
      return { targets: fetchTargets(xml), error: '' }
    } catch (error) {
      try {
        return {
          targets: [{ key: '', name: fetchEntityName(xml) }],
          error: error instanceof Error ? error.message : 'Invalid query.'
        }
      } catch {
        return { targets: [], error: error instanceof Error ? error.message : 'Invalid query.' }
      }
    }
  }, [xml])
  const targets = targetInfo.targets
  const baseName = targets[0]?.name
  const selectedTargetName = targets.find((item) => item.key === target)?.name
  const currentMetadata =
    !targetInfo.error && metadata?.base === baseName && metadata.target === selectedTargetName && metadata.targetKey === target
      ? metadata
      : null
  const selectedRelationship = currentMetadata?.relationships.find((item) => item.SchemaName === relationship)
  const relatedName = selectedRelationship
    ? selectedRelationship.ReferencingEntity === currentMetadata?.base
      ? selectedRelationship.ReferencedEntity
      : selectedRelationship.ReferencingEntity
    : undefined
  const targetNames = [...new Set([...targets.map((item) => item.name), ...(relatedName ? [relatedName] : [])])].sort().join(',')
  useEffect(() => {
    let active = true
    if (!targetNames) return
    const timer = setTimeout(() => {
      void fetchFriendlyNames(targetNames.split(',')).then((result) => {
        if (active) {
          setNames((previous) => ({ ...previous, ...result.labels }))
          setNamesUnavailable(result.unavailable)
        }
      })
    }, 400)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [targetNames])
  const relationshipNames = useMemo(() => {
    if (!currentMetadata) return ''
    return [
      ...new Set(
        currentMetadata.relationships
          .map((item) => (item.ReferencingEntity === currentMetadata.base ? item.ReferencedEntity : item.ReferencingEntity))
          .filter(Boolean)
      )
    ]
      .sort()
      .join(',')
  }, [currentMetadata])
  useEffect(() => {
    let active = true
    if (!relationshipNames) return
    void fetchRelatedTableNames(relationshipNames.split(',')).then((result) => {
      if (active) {
        setNames((previous) => ({ ...previous, ...result.labels }))
        if (result.unavailable) setNamesUnavailable(true)
      }
    })
    return () => {
      active = false
    }
  }, [relationshipNames])

  useEffect(() => {
    let active = true
    if (!baseName || !selectedTargetName || targetInfo.error) return
    const timer = setTimeout(() => {
      setMetadataLoading(true)
      setMetadataError('')
      void Promise.resolve()
        .then(() => Promise.all([
          retrieveAttributes(`LogicalName='${selectedTargetName}'`, undefined, ['LogicalName', 'IsValidForRead']),
          retrieveEntity(
            `LogicalName='${baseName}'`,
            ['LogicalName'],
            [{ property: 'ManyToOneRelationships' }, { property: 'OneToManyRelationships' }]
          )
        ]))
        .then(([attributes, relations]) => {
          if (!active) return
          const data = relations as { ManyToOneRelationships?: Relationship[]; OneToManyRelationships?: Relationship[] }
          const columns = (attributes.value as { LogicalName?: string; IsValidForRead?: boolean }[])
            .filter((attribute) => attribute.LogicalName && attribute.IsValidForRead !== false)
            .map((attribute) => attribute.LogicalName!)
            .sort()
          const relationships = [...(data.ManyToOneRelationships ?? []), ...(data.OneToManyRelationships ?? [])]
          setMetadata({ target: selectedTargetName, targetKey: target, base: baseName, attributes: columns, relationships })
          setColumn(columns[0] ?? '')
          setFilterColumn(columns[0] ?? '')
          setRelationship(relationships[0]?.SchemaName ?? '')
        })
        .catch((err: unknown) => {
          if (active) setMetadataError(err instanceof Error ? err.message : 'Metadata could not be loaded.')
        })
        .finally(() => {
          if (active) setMetadataLoading(false)
        })
    }, 400)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [baseName, selectedTargetName, target, targetInfo.error, metadataRevision])

  const resetBuilder = () => {
    setTarget('')
    setMetadata(null)
    setMetadataLoading(false)
    setMetadataError('')
    setColumn('')
    setFilterColumn('')
    setOperator('eq')
    setValue('')
    setRelationship('')
  }

  const edit = (operation: (current: Metadata) => string) => {
    try {
      if (!currentMetadata) throw new Error('Wait for metadata to load.')
      const current = fetchTargets(xml)
      if (
        current[0].name !== currentMetadata.base ||
        current.find((item) => item.key === target)?.name !== currentMetadata.target
      ) {
        throw new Error('The query changed. Reload metadata before making guided edits.')
      }
      setXml(formatFetchXml(operation(currentMetadata)))
      setPreview(null)
      setSelected(new Set())
      setCapability(null)
      setBulkReport(null)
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
      const formatted = formatFetchXml(xml)
      setXml(formatted)
      if (action === 'preview') {
        setCapability(null)
        setBulkReport(null)
        const result = await fetchPreview(formatted, controller.signal)
        if (controller.signal.aborted) throw new DOMException('Fetch cancelled.', 'AbortError')
        setPreview(result)
        setSelected(new Set())
        setMessage(`Preview: ${result.data.length} rows returned. This is not a full count.`)
        const state = await resolveStateTransitions(fetchEntityName(formatted))
        if (controller.signal.aborted) throw new DOMException('Fetch cancelled.', 'AbortError')
        if (state.supported && state.primaryIdAttribute !== result.uniqueidattribute) {
          setCapability({ supported: false, reason: 'Primary ID metadata changed; run the preview again.' })
        } else {
          setCapability(state)
        }
      } else {
        const options = { signal: controller.signal, onProgress: setProgress }
        if (action === 'count') {
          const count = await countFetchRows(formatted, options)
          setMessage(`Complete result-row count: ${count}. Live changes during paging may affect this result.`)
        } else {
          const rows = await exportFetchRows(formatted, options)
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

  const format = () => {
    try {
      setXml(formatFetchXml(xml))
      setError('')
      setMessage('FetchXML formatted.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not format FetchXML.')
    }
  }
  const eligible = (row: Record<string, unknown>) =>
    prepareStateTransitionTargets([row[preview?.uniqueidattribute ?? '']]).ids.length === 1
  const selectedValues = preview ? [...selected].map((index) => preview.data[index][preview.uniqueidattribute]) : []
  const selectedIds = prepareStateTransitionTargets(selectedValues).ids
  const projectionSafe = preview ? hasBaseIdProjection(xml, preview.uniqueidattribute) : false

  const changeState = async (action: StateTransitionAction) => {
    if (!capability?.supported || !projectionSafe || !selectedIds.length || busy) return
    const table = friendlyTableName(capability.logicalName, names[capability.logicalName])
    if (
      !window.confirm(`${action === 'activate' ? 'Activate' : 'Deactivate'} ${selectedIds.length} selected ${table} record(s)?`)
    )
      return
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setCancelable(true)
    setBulkProgress('')
    setBulkReport(null)
    setError('')
    setMessage('')
    try {
      const result = await executeStateTransition(capability, action, selectedIds, {
        signal: controller.signal,
        onProgress: (progress) =>
          setBulkProgress(
            `${progress.completed}/${progress.total} processed; ${progress.succeeded} succeeded, ${progress.failed} failed.`
          )
      })
      setBulkReport(result)
      setSelected(new Set())
      setCapability({ supported: false, reason: 'Run preview again before changing states; the displayed data may be stale.' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'State change failed.')
      setCapability({ supported: false, reason: 'Run preview again before changing states; the displayed data may be stale.' })
    } finally {
      abort.current = null
      setBusy(false)
      setCancelable(false)
    }
  }

  return (
    <div className="mx-auto max-w-screen-2xl space-y-5 p-6">
      <header>
        <h1 className="text-xl font-semibold">FetchXML</h1>
        <p className="text-sm text-slate-500">
          Paste and edit FetchXML, preview a page, or explicitly count or export all matching rows.
        </p>
        {targets[0] && (
          <p className="text-sm text-slate-500">Table: {friendlyTableName(targets[0].name, names[targets[0].name])}</p>
        )}
      </header>
      <div
        role="toolbar"
        aria-label="Fetch commands"
        className="sticky top-0 z-10 flex flex-wrap gap-2 border-b border-slate-200 bg-white py-3 dark:border-slate-800 dark:bg-slate-900"
      >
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
        <Button disabled={busy} variant="secondary" onClick={format}>
          Format
        </Button>
        <Button disabled={!busy || !cancelable} variant="danger" onClick={() => abort.current?.abort()}>
          Cancel
        </Button>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          <Field label="FetchXML">
            {(id) => (
              <textarea
                id={id}
                rows={10}
                value={xml}
                disabled={busy}
                onChange={(event) => {
                  const nextXml = event.target.value
                  let nextBase: string | undefined
                  try {
                    nextBase = fetchEntityName(nextXml)
                  } catch {
                    nextBase = undefined
                  }
                  let nextTargets: ReturnType<typeof fetchTargets> | null = null
                  try {
                    nextTargets = fetchTargets(nextXml)
                  } catch {
                    /* Builder remains disabled until XML is valid. */
                  }
                  if (
                    nextBase !== baseName ||
                    targetInfo.error ||
                    !nextTargets ||
                    !nextTargets.some((item) => item.key === target && item.name === selectedTargetName)
                  )
                    resetBuilder()
                  setXml(nextXml)
                  setPreview(null)
                  setSelected(new Set())
                  setCapability(null)
                  setBulkReport(null)
                }}
                className={`${inputClass} font-mono`}
                spellCheck={false}
              />
            )}
          </Field>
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
          {bulkProgress && (
            <p role="status" className="text-sm">
              {bulkProgress}
            </p>
          )}
          {bulkReport && (
            <div role="status" className="space-y-1 text-sm">
              <p>
                {bulkReport.cancelled ? 'Cancelled. ' : ''}
                {bulkReport.succeeded.length} succeeded, {bulkReport.failed.length} failed, {bulkReport.notAttempted.length} not
                attempted.
              </p>
              {bulkReport.succeeded.map((id) => (
                <p key={id}>Succeeded: {id}</p>
              ))}
              {bulkReport.failed.map(({ id, reason }) => (
                <p key={id}>
                  Failed: {id} — {reason}
                </p>
              ))}
              {bulkReport.notAttempted.map((id) => (
                <p key={id}>Not attempted: {id}</p>
              ))}
              {bulkReport.invalid.length > 0 && <p>Invalid IDs: {bulkReport.invalid.length}; no updates attempted.</p>}
            </div>
          )}
          {preview && (
            <section>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => setView('table')}>
                  Table
                </Button>
                <Button variant="secondary" onClick={() => setView('json')}>
                  JSON
                </Button>
                <span>
                  {selected.size} rows selected ({selectedIds.length} unique records)
                </span>
                <Button
                  disabled={busy || !capability?.supported || !projectionSafe || !selectedIds.length}
                  variant="secondary"
                  onClick={() => void changeState('activate')}
                >
                  Activate selected
                </Button>
                <Button
                  disabled={busy || !capability?.supported || !projectionSafe || !selectedIds.length}
                  variant="secondary"
                  onClick={() => void changeState('deactivate')}
                >
                  Deactivate selected
                </Button>
              </div>
              {!projectionSafe && (
                <p className="text-sm text-slate-500">
                  Include the unaliased base primary ID in the projection to change states.
                </p>
              )}
              {capability && !capability.supported && (
                <p className="text-sm text-slate-500">State actions unavailable: {capability.reason}</p>
              )}
              {view === 'table' ? (
                <div className="mt-2 rounded bg-slate-950 p-3">
                  <TerminalOutput
                    output={{ type: CliResponseType.Table, response: preview, message: 'Preview only.', success: true }}
                    selection={{
                      selected,
                      selectable: (row) => !busy && eligible(row),
                      toggleRow: (index) =>
                        setSelected((previous) => {
                          const next = new Set(previous)
                          if (next.has(index)) next.delete(index)
                          else next.add(index)
                          return next
                        }),
                      toggleAll: () =>
                        setSelected((previous) => {
                          const indices = preview.data.flatMap((row, index) => (eligible(row) ? [index] : []))
                          return indices.every((index) => previous.has(index)) ? new Set() : new Set(indices)
                        })
                    }}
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
        <aside
          aria-label="Query builder"
          className="rounded-xl bg-white p-5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
        >
          <h2 className="text-base font-semibold">Query builder</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Build on the XML without replacing it. Review changes before running.
          </p>
          <fieldset disabled={busy}>
            <section aria-labelledby="builder-target" className="space-y-3 border-b border-slate-200 py-4 dark:border-slate-700">
              <h3 id="builder-target" className="text-sm font-semibold">
                Target
              </h3>
              <Field label="Column/filter target">
                {(id) => (
                  <Select
                    id={id}
                    value={target}
                    onChange={(event) => {
                      setMetadata(null)
                      setColumn('')
                      setFilterColumn('')
                      setOperator('eq')
                      setValue('')
                      setRelationship('')
                      setTarget(event.target.value)
                    }}
                  >
                    <option value="">
                      {targets[0] ? friendlyTableName(targets[0].name, names[targets[0].name]) : 'Base table'}
                    </option>
                    {targets
                      .filter((item) => item.key)
                      .map((item) => (
                        <option key={item.key} value={item.key}>
                          {friendlyTableName(item.name, names[item.name])} — {item.key}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
              {targetInfo.error && (
                <p role="status" className="text-xs text-slate-500">
                  {targetInfo.error}
                </p>
              )}
              {metadataLoading && (
                <p role="status" className="text-xs text-slate-500">
                  Loading table metadata…
                </p>
              )}
              {metadataError && (
                <p role="alert" className="text-xs text-red-600">
                  Metadata unavailable: {metadataError}
                </p>
              )}
              {namesUnavailable && (
                <p role="status" className="text-xs text-slate-500">
                  Some table names could not be loaded; showing logical names.
                </p>
              )}
              <Button
                size="sm"
                disabled={metadataLoading || !!targetInfo.error}
                variant="secondary"
                onClick={() => {
                  setMetadata(null)
                  setMetadataRevision((previous) => previous + 1)
                }}
              >
                Reload metadata
              </Button>
            </section>
            <section aria-labelledby="builder-columns" className="space-y-3 border-b border-slate-200 py-4 dark:border-slate-700">
              <h3 id="builder-columns" className="text-sm font-semibold">
                Columns
              </h3>
              <Field label="Column">
                {(id) => (
                  <Select
                    id={id}
                    value={currentMetadata ? column : ''}
                    disabled={!currentMetadata || metadataLoading}
                    onChange={(event) => setColumn(event.target.value)}
                  >
                    {!currentMetadata && <option value="">Metadata unavailable</option>}
                    {currentMetadata?.attributes.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Button
                size="sm"
                disabled={!currentMetadata || metadataLoading || !column}
                variant="secondary"
                onClick={() => edit(() => addColumn(xml, target, column))}
              >
                Add column
              </Button>
            </section>
            <section aria-labelledby="builder-filters" className="space-y-3 border-b border-slate-200 py-4 dark:border-slate-700">
              <h3 id="builder-filters" className="text-sm font-semibold">
                Filters
              </h3>
              <Field label="Filter column">
                {(id) => (
                  <Select
                    id={id}
                    value={currentMetadata ? filterColumn : ''}
                    disabled={!currentMetadata || metadataLoading}
                    onChange={(event) => setFilterColumn(event.target.value)}
                  >
                    {!currentMetadata && <option value="">Metadata unavailable</option>}
                    {currentMetadata?.attributes.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Filter operator">
                {(id) => (
                  <Select
                    id={id}
                    value={operator}
                    disabled={!currentMetadata || metadataLoading}
                    onChange={(event) => setOperator(event.target.value)}
                  >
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
                    disabled={!currentMetadata || metadataLoading || operator === 'null' || operator === 'not-null'}
                  />
                )}
              </Field>
              <Button
                size="sm"
                disabled={!currentMetadata || metadataLoading || !filterColumn}
                variant="secondary"
                onClick={() => edit(() => addCondition(xml, target, filterColumn, operator, value))}
              >
                Add filter
              </Button>
            </section>
            <section aria-labelledby="builder-related" className="space-y-3 pt-4">
              <h3 id="builder-related" className="text-sm font-semibold">
                Related tables
              </h3>
              <Field label="Base table relationship">
                {(id) => (
                  <Select
                    id={id}
                    value={currentMetadata ? relationship : ''}
                    disabled={!currentMetadata || metadataLoading || !currentMetadata.relationships.length}
                    onChange={(event) => setRelationship(event.target.value)}
                  >
                    {!currentMetadata?.relationships.length && <option value="">No relationships available</option>}
                    {currentMetadata?.relationships.map((item) => (
                      <option key={item.SchemaName} value={item.SchemaName}>
                        {friendlyTableName(
                          item.ReferencingEntity === currentMetadata.base ? item.ReferencedEntity : item.ReferencingEntity,
                          names[item.ReferencingEntity === currentMetadata.base ? item.ReferencedEntity : item.ReferencingEntity]
                        )}{' '}
                        — {item.SchemaName}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {relatedName && (
                <p className="text-xs text-slate-500">Related table: {friendlyTableName(relatedName, names[relatedName])}</p>
              )}
              <Button
                size="sm"
                disabled={!currentMetadata || metadataLoading || !relationship}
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
            </section>
          </fieldset>
        </aside>
      </div>
    </div>
  )
}
