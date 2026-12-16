import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CircleCheck, CircleSlash, Info } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Field, Select, TextInput, inputClass } from '@/components/ui/Field'
import { Toast, type ToastMessage } from '@/components/ui/Toast'
import { getRecordUrl } from '@/domain/helpers/crmutil'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Tabs } from '@/components/ui/Tabs'
import { TerminalOutput } from '@/components/cli/TerminalOutput'
import { CliResponseType } from '@/domain/interfaces/CliResponse'
import { retrieveAttributes, retrieveEntity } from '@/lib/dataverse'
import { countFetchRows, downloadFetchRows, exportFetchRows } from '@/lib/fetchAll'
import { fetchEntityName, fetchPreview, type PreviewResult } from '@/lib/fetchPreview'
import { addColumn, addCondition, addRelationship, fetchTargets, starterFetch, type Relationship } from './guidedFetch'
import { formatFetchXml } from './formatFetchXml'
import {
  columnOptionLabel,
  fetchAllTables,
  fetchAttributeLabels,
  fetchFriendlyNames,
  fetchRelatedTableNames,
  friendlyTableName,
  resultColumnLabel,
  type AttributeLabels,
  type ColumnLabelContext,
  type NameMode,
  type TableInfo
} from './friendlyNames'
import { FetchTree } from './FetchTree'
import { TablePicker } from './TablePicker'
import { nodeAt, parseFetchTree, removeNode, targetKeyFor, updateNodeAttributes, type FetchNode } from './fetchTreeModel'
import {
  executeStateTransition,
  prepareStateTransitionTargets,
  resolveStateTransitions,
  type StateTransitionAction,
  type StateTransitionCapability,
  type StateTransitionResult
} from './stateTransitions'
import { hasBaseIdProjection } from './selection'

type Metadata = {
  target: string
  targetKey: string
  base: string
  attributes: string[]
  labels: Record<string, string>
  relationships: Relationship[]
}
type BuilderTab = 'columns' | 'filters' | 'related'
type MainTab = 'xml' | 'results'

const initialXml = '<fetch>\n  <entity name="account">\n    <attribute name="name" />\n  </entity>\n</fetch>'
const builderTabs: { id: BuilderTab; label: string }[] = [
  { id: 'columns', label: 'Columns' },
  { id: 'filters', label: 'Filters' },
  { id: 'related', label: 'Related tables' }
]
const nameModeKey = 'u365.queryStudio.nameMode'

function storedNameMode(): NameMode {
  try {
    return localStorage.getItem(nameModeKey) === 'logical' ? 'logical' : 'friendly'
  } catch {
    return 'friendly'
  }
}

/** Link-entity aliases and user column aliases of a query, read leniently so headers still resolve for odd XML. */
function labelContext(xml: string, labels: AttributeLabels): ColumnLabelContext | null {
  try {
    const base = fetchEntityName(xml)
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement
    const aliases: Record<string, string> = {}
    for (const link of Array.from(root.querySelectorAll('link-entity'))) {
      const alias = link.getAttribute('alias')
      const name = link.getAttribute('name')
      if (alias && name) aliases[alias] = name
    }
    const columnAliases = new Set(
      Array.from(root.querySelectorAll('attribute[alias]')).map((element) => element.getAttribute('alias')!)
    )
    return { base, aliases, columnAliases, labels }
  } catch {
    return null
  }
}

function pageSummary(page: PreviewResult) {
  if (!page.data.length) return 'No rows'
  const start = (page.page - 1) * page.pageSize + 1
  return `Rows ${start.toLocaleString()}–${(start + page.data.length - 1).toLocaleString()}`
}

export function FetchPage() {
  const [xml, setXml] = useState(initialXml)
  const starterXml = useRef(initialXml)
  const [tables, setTables] = useState<TableInfo[] | null>(null)
  const [tablesUnavailable, setTablesUnavailable] = useState(false)
  const [tab, setTab] = useState<BuilderTab>('columns')
  const [mainTab, setMainTab] = useState<MainTab>('xml')
  const [nameMode, setNameModeState] = useState<NameMode>(storedNameMode)
  const [target, setTarget] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  const [namesUnavailable, setNamesUnavailable] = useState(false)
  const [columnLabels, setColumnLabels] = useState<AttributeLabels>({})
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [metadataLoading, setMetadataLoading] = useState(false)
  const [metadataError, setMetadataError] = useState('')
  const [metadataRevision, setMetadataRevision] = useState(0)
  const [column, setColumn] = useState('')
  const [filterColumn, setFilterColumn] = useState('')
  const [operator, setOperator] = useState('eq')
  const [value, setValue] = useState('')
  const [relationship, setRelationship] = useState('')
  const [treeSelection, setTreeSelection] = useState<{ path: number[]; tag: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [cancelable, setCancelable] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const toastId = useRef(0)
  /** Shows a status toast; sticky ones stay until dismissed. An empty text clears it. */
  const setMessage = useCallback(
    (text: string, sticky = false) => setToast(text ? { id: ++toastId.current, text, sticky } : null),
    []
  )
  const dismissToast = useCallback(() => setToast(null), [])
  const [error, setError] = useState('')
  const [pages, setPages] = useState<PreviewResult[]>([])
  const [pageIndex, setPageIndex] = useState(0)
  const [previewXml, setPreviewXml] = useState('')
  const [view, setView] = useState<'table' | 'json'>('table')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [capability, setCapability] = useState<StateTransitionCapability | null>(null)
  const [bulkReport, setBulkReport] = useState<StateTransitionResult | null>(null)
  const [bulkProgress, setBulkProgress] = useState('')
  const abort = useRef<AbortController | null>(null)
  const preview = pages[pageIndex] ?? null
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    let active = true
    void Promise.resolve()
      .then(fetchAllTables)
      .then((list) => {
        if (!active) return
        setTables(list)
        const labels: Record<string, string> = {}
        for (const item of list) if (item.displayName) labels[item.logicalName] = item.displayName
        setNames((previous) => ({ ...labels, ...previous }))
      })
      .catch(() => {
        if (active) setTablesUnavailable(true)
      })
    return () => {
      active = false
    }
  }, [])
  const setNameMode = (mode: NameMode) => {
    setNameModeState(mode)
    try {
      localStorage.setItem(nameModeKey, mode)
    } catch {
      /* Preference is a convenience only. */
    }
  }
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
  const treeInfo = useMemo(() => {
    try {
      return { tree: parseFetchTree(xml), error: '' }
    } catch (error) {
      return { tree: null, error: error instanceof Error ? error.message : 'Invalid query.' }
    }
  }, [xml])
  const selectedTreePath =
    treeSelection && treeInfo.tree && nodeAt(treeInfo.tree, treeSelection.path)?.tag === treeSelection.tag
      ? treeSelection.path
      : null
  const targets = targetInfo.targets
  const baseName = targets[0]?.name
  const selectedTargetName = targets.find((item) => item.key === target)?.name
  const baseTableLabel = baseName
    ? (tables?.find((item) => item.logicalName === baseName)?.label ?? friendlyTableName(baseName, names[baseName]))
    : ''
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
  const treeTables = useMemo(() => {
    const found = new Set<string>()
    const walk = (node: FetchNode) => {
      if ((node.tag === 'entity' || node.tag === 'link-entity') && node.attributes.name) found.add(node.attributes.name)
      node.children.forEach(walk)
    }
    if (treeInfo.tree) walk(treeInfo.tree)
    return found
  }, [treeInfo.tree])
  const targetNames = [...new Set([...targets.map((item) => item.name), ...treeTables, ...(relatedName ? [relatedName] : [])])]
    .filter((name) => /^[a-z][a-z0-9_]*$/i.test(name))
    .sort()
    .join(',')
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
      void fetchAttributeLabels(targetNames.split(',')).then((result) => {
        if (active) setColumnLabels((previous) => ({ ...previous, ...result.labels }))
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
        .then(() =>
          Promise.all([
            retrieveAttributes(`LogicalName='${selectedTargetName}'`, undefined, [
              'LogicalName',
              'IsValidForRead',
              'DisplayName'
            ]),
            retrieveEntity(
              `LogicalName='${baseName}'`,
              ['LogicalName'],
              [{ property: 'ManyToOneRelationships' }, { property: 'OneToManyRelationships' }]
            )
          ])
        )
        .then(([attributes, relations]) => {
          if (!active) return
          const data = relations as { ManyToOneRelationships?: Relationship[]; OneToManyRelationships?: Relationship[] }
          const readable = (
            attributes.value as {
              LogicalName?: string
              IsValidForRead?: boolean
              DisplayName?: { UserLocalizedLabel?: { Label?: string } }
            }[]
          ).filter((attribute) => attribute.LogicalName && attribute.IsValidForRead !== false)
          const columns = readable.map((attribute) => attribute.LogicalName!).sort()
          const labels: Record<string, string> = {}
          for (const attribute of readable) {
            const label = attribute.DisplayName?.UserLocalizedLabel?.Label?.trim()
            if (label) labels[attribute.LogicalName!] = label
          }
          const relationships = [...(data.ManyToOneRelationships ?? []), ...(data.OneToManyRelationships ?? [])]
          setMetadata({
            target: selectedTargetName,
            targetKey: target,
            base: baseName,
            attributes: columns,
            labels,
            relationships
          })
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

  /** Table text honouring the name toggle. */
  const tableText = (name: string) => (nameMode === 'friendly' ? friendlyTableName(name, names[name]) : name)
  const columnLabel = (table: string, name: string) =>
    (currentMetadata?.target === table ? currentMetadata.labels[name] : undefined) ?? columnLabels[table]?.[name]
  const columnText = (name: string) => columnOptionLabel(name, currentMetadata?.labels[name], nameMode)
  const treeLabels = {
    table: (name: string) => (nameMode === 'friendly' && names[name] ? names[name] : name),
    column: (table: string, name: string) => (nameMode === 'friendly' && columnLabel(table, name)) || name
  }
  const headerContext = useMemo(() => labelContext(previewXml, columnLabels), [previewXml, columnLabels])
  const headerLabel =
    nameMode === 'friendly' && headerContext ? (key: string) => resultColumnLabel(key, headerContext) : undefined

  const clearResults = () => {
    setPages([])
    setPageIndex(0)
    setPreviewXml('')
    setSelected(new Set())
    setCapability(null)
    setBulkReport(null)
    setBulkProgress('')
  }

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

  const selectTarget = (key: string) => {
    setMetadata(null)
    setColumn('')
    setFilterColumn('')
    setOperator('eq')
    setValue('')
    setRelationship('')
    setTarget(key)
  }

  /** Accepts XML produced by a guided edit (builder or tree). Results stay visible but are marked out of date. */
  const applyXml = (next: string, note: string) => {
    let nextTargets: ReturnType<typeof fetchTargets> | null = null
    try {
      nextTargets = fetchTargets(next)
    } catch {
      /* Builder stays disabled until the XML is valid again. */
    }
    if (
      nextTargets?.[0]?.name !== baseName ||
      !nextTargets.some((item) => item.key === target && item.name === selectedTargetName)
    ) {
      resetBuilder()
    }
    setXml(next)
    setError('')
    setMessage(note)
  }

  const switchTable = (table: TableInfo) => {
    if (table.logicalName === baseName) return
    const edited = xml.trim() !== '' && xml !== starterXml.current
    if (edited && !window.confirm(`Switch to ${table.label}? This clears the current FetchXML query.`)) return
    let next: string
    try {
      next = starterFetch(table.logicalName, table.primaryId, table.primaryName)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch tables.')
      return
    }
    starterXml.current = next
    resetBuilder()
    setXml(next)
    setTreeSelection(null)
    clearResults()
    setMainTab('xml')
    setError('')
    setMessage(`Started a new query for ${table.label}.`)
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
      applyXml(formatFetchXml(operation(currentMetadata)), 'Query updated.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not edit FetchXML.')
    }
  }

  const selectTreeNode = (node: FetchNode) => {
    setTreeSelection({ path: node.path, tag: node.tag })
    const key = targetKeyFor(node)
    if (key !== undefined && key !== target && !targetInfo.error && targets.some((item) => item.key === key)) selectTarget(key)
  }

  const removeTreeNode = (node: FetchNode, summary: string) => {
    if (node.children.length && !window.confirm(`Remove this <${node.tag}> and everything inside it?`)) return
    try {
      applyXml(removeNode(xml, node.path), `Removed ${summary}.`)
      setTreeSelection(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove that element.')
    }
  }

  const updateTreeNode = (node: FetchNode, changes: Record<string, string>, summary: string) => {
    try {
      applyXml(updateNodeAttributes(xml, node.path, changes), `Updated ${summary}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update that element.')
    }
  }

  const begin = () => {
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setCancelable(true)
    setProgress(null)
    setError('')
    setMessage('')
    return controller
  }
  const finish = () => {
    abort.current = null
    setBusy(false)
    setCancelable(false)
  }
  const cancelled = (controller: AbortController) => {
    if (controller.signal.aborted) throw new DOMException('Fetch cancelled.', 'AbortError')
  }
  const pageMessage = (page: PreviewResult) =>
    page.pageable
      ? `Page ${page.page}: ${page.data.length} rows returned. ${page.moreRecords ? 'More records are available.' : 'Last page.'}`
      : `Preview: ${page.data.length} rows returned. This is not a full count.`

  const run = async (action: 'preview' | 'count' | 'json' | 'csv') => {
    const controller = begin()
    try {
      const formatted = formatFetchXml(xml)
      setXml(formatted)
      if (action === 'preview') {
        setCapability(null)
        setBulkReport(null)
        setBulkProgress('')
        const result = await fetchPreview(formatted, controller.signal)
        cancelled(controller)
        setPages([result])
        setPageIndex(0)
        setPreviewXml(formatted)
        setSelected(new Set())
        setMainTab('results')
        setMessage(
          `Preview: ${result.data.length} rows returned. ${result.moreRecords ? 'More records are available on the next page.' : 'This is not a full count.'}`
        )
        const state = await resolveStateTransitions(fetchEntityName(formatted))
        cancelled(controller)
        if (state.supported && state.primaryIdAttribute !== result.uniqueidattribute) {
          setCapability({ supported: false, reason: 'Primary ID metadata changed; run the preview again.' })
        } else {
          setCapability(state)
        }
      } else {
        const options = { signal: controller.signal, onProgress: setProgress }
        if (action === 'count') {
          const count = await countFetchRows(formatted, options)
          setMessage(`Complete result-row count: ${count}. Live changes during paging may affect this result.`, true)
        } else {
          const rows = await exportFetchRows(formatted, options)
          downloadFetchRows(rows, action)
          setMessage(`Prepared ${rows.length} rows; download requested. Live changes during paging may affect this result.`, true)
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fetch operation failed.')
    } finally {
      finish()
    }
  }

  const goToPage = async (index: number) => {
    if (index < 0 || busy) return
    if (pages[index]) {
      setPageIndex(index)
      setSelected(new Set())
      setMessage(pageMessage(pages[index]))
      return
    }
    const previous = pages[index - 1]
    if (!previous?.moreRecords) return
    const controller = begin()
    try {
      const result = await fetchPreview(previewXml, controller.signal, { page: previous.page + 1, cookie: previous.nextCookie })
      cancelled(controller)
      setPages((current) => [...current.slice(0, index), result])
      setPageIndex(index)
      setSelected(new Set())
      setMessage(pageMessage(result))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the next page.')
    } finally {
      finish()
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
  const projectionSafe = preview ? hasBaseIdProjection(previewXml, preview.uniqueidattribute) : false
  const formattedXml = useMemo(() => formatSafe(xml), [xml])
  const stale = !!preview && formattedXml !== previewXml
  const stateBlocker = !projectionSafe
    ? 'Include the unaliased base primary ID in the projection to change states.'
    : capability && !capability.supported
      ? `State actions unavailable: ${capability.reason}`
      : ''
  const stateDisabled = busy || !capability?.supported || !projectionSafe || !selectedIds.length
  const recordLink = preview?.primarynameattribute
    ? (key: string, row: Record<string, unknown>) => {
        if (key !== preview.primarynameattribute) return undefined
        const [id] = prepareStateTransitionTargets([row[preview.uniqueidattribute]]).ids
        return id ? getRecordUrl(preview.logicalName, id) : undefined
      }
    : undefined

  const changeState = async (action: StateTransitionAction) => {
    if (!capability?.supported || !projectionSafe || !selectedIds.length || busy) return
    const table = friendlyTableName(capability.logicalName, names[capability.logicalName])
    if (
      !window.confirm(`${action === 'activate' ? 'Activate' : 'Deactivate'} ${selectedIds.length} selected ${table} record(s)?`)
    )
      return
    const controller = begin()
    setBulkProgress('')
    setBulkReport(null)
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
      finish()
    }
  }

  const mainTabs: { id: MainTab; label: string }[] = [
    { id: 'xml', label: 'FetchXML' },
    { id: 'results', label: 'Results' }
  ]

  return (
    <div className="mx-auto max-w-screen-2xl space-y-5 p-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Query Studio</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Build, preview, count and export FetchXML queries.</p>
      </header>
      <div
        role="toolbar"
        aria-label="Fetch commands"
        className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white py-3 dark:border-slate-800 dark:bg-slate-900"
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
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">Names</span>
          <SegmentedControl
            label="Column and table names"
            value={nameMode}
            onChange={setNameMode}
            options={[
              { value: 'friendly', label: 'Friendly' },
              { value: 'logical', label: 'Logical' }
            ]}
          />
        </div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_20rem_22rem]">
        <div className="min-w-0 space-y-4">
          {progress !== null && busy && <p role="status">Processed {progress} rows…</p>}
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
          <Tabs label="Query and results" tabs={mainTabs} active={mainTab} onChange={setMainTab}>
            {mainTab === 'xml' && (
              <Field label="FetchXML">
                {(id) => (
                  <textarea
                    id={id}
                    rows={20}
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
                    }}
                    className={`${inputClass} font-mono`}
                    spellCheck={false}
                  />
                )}
              </Field>
            )}
            {mainTab === 'results' &&
              (preview ? (
                <section aria-label="Preview results" className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedControl
                      label="Result view"
                      value={view}
                      onChange={setView}
                      options={[
                        { value: 'table', label: 'Table' },
                        { value: 'json', label: 'JSON' }
                      ]}
                    />
                    <StateAction
                      label={`Activate ${selectedIds.length} selected record${selectedIds.length === 1 ? '' : 's'}`}
                      hint={stateBlocker}
                      count={selectedIds.length}
                      disabled={stateDisabled}
                      onClick={() => void changeState('activate')}
                    >
                      <CircleCheck aria-hidden className="size-4 text-emerald-600 dark:text-emerald-400" />
                    </StateAction>
                    <StateAction
                      label={`Deactivate ${selectedIds.length} selected record${selectedIds.length === 1 ? '' : 's'}`}
                      hint={stateBlocker}
                      count={selectedIds.length}
                      disabled={stateDisabled}
                      onClick={() => void changeState('deactivate')}
                    >
                      <CircleSlash aria-hidden className="size-4 text-red-600 dark:text-red-400" />
                    </StateAction>
                    {stateBlocker && (
                      <span title={stateBlocker} className="text-slate-400">
                        <Info aria-hidden className="size-4" />
                        <span className="sr-only">{stateBlocker}</span>
                      </span>
                    )}
                    {stale && (
                      <span
                        role="status"
                        title="The query has changed since these results were loaded. Run preview to refresh them."
                        className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
                      >
                        <AlertTriangle aria-hidden className="size-3.5" />
                        <span aria-hidden>Out of date</span>
                        <span className="sr-only">The query has changed since these results were loaded.</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void run('preview')}
                          className="underline underline-offset-2 hover:no-underline disabled:opacity-50"
                        >
                          Refresh
                        </button>
                      </span>
                    )}
                    {preview.pageable && (pages.length > 1 || preview.moreRecords) && (
                      <nav aria-label="Result pages" className="ml-auto flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy || pageIndex === 0}
                          onClick={() => void goToPage(pageIndex - 1)}
                        >
                          ‹ Previous
                        </Button>
                        <span className="text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
                          Page {preview.page} · {pageSummary(preview)}
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy || (!pages[pageIndex + 1] && !preview.moreRecords)}
                          onClick={() => void goToPage(pageIndex + 1)}
                        >
                          Next ›
                        </Button>
                      </nav>
                    )}
                  </div>
                  {view === 'table' ? (
                    <div className="rounded bg-slate-950 p-3">
                      <TerminalOutput
                        output={{ type: CliResponseType.Table, response: preview, message: 'Preview only.', success: true }}
                        columnLabel={headerLabel}
                        recordLink={recordLink}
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
                    <>
                      {nameMode === 'friendly' && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">JSON always shows logical names.</p>
                      )}
                      <pre className="max-h-[32rem] overflow-auto rounded bg-slate-950 p-3 text-xs text-slate-100">
                        {JSON.stringify(preview.data, null, 2)}
                      </pre>
                    </>
                  )}
                </section>
              ) : (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">Run a preview to see results.</p>
              ))}
          </Tabs>
        </div>
        <div className="space-y-5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-auto xl:contents xl:space-y-0">
          <section
            aria-label="Query structure"
            className={`${railPanel} xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-auto`}
          >
            <h2 className="text-base font-semibold">Query structure</h2>
            <p className="mt-1 mb-3 text-sm text-slate-500 dark:text-slate-400">
              Select an element to edit or remove it. Stays in sync with the XML.
            </p>
            <FetchTree
              tree={treeInfo.tree}
              error={treeInfo.error}
              selected={selectedTreePath}
              disabled={busy}
              labels={treeLabels}
              onSelect={selectTreeNode}
              onRemove={removeTreeNode}
              onUpdate={updateTreeNode}
            />
          </section>
          <aside
            aria-label="Query builder"
            className={`${railPanel} xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-auto`}
          >
            <h2 className="text-base font-semibold">Query builder</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Adds to the XML. Review changes before running.</p>
            <fieldset disabled={busy} className="mt-4 space-y-4">
              <div className="space-y-3">
                <Field label="Table">
                  {(id) => <TablePicker id={id} tables={tables} current={baseTableLabel} disabled={busy} onPick={switchTable} />}
                </Field>
                {tablesUnavailable && (
                  <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
                    Table list unavailable; edit the XML to change tables.
                  </p>
                )}
                <Field label="Apply to">
                  {(id) => (
                    <Select id={id} value={target} onChange={(event) => selectTarget(event.target.value)}>
                      <option value="">{targets[0] ? tableText(targets[0].name) : 'Base table'}</option>
                      {targets
                        .filter((item) => item.key)
                        .map((item) => (
                          <option key={item.key} value={item.key}>
                            {tableText(item.name)} — {item.key}
                          </option>
                        ))}
                    </Select>
                  )}
                </Field>
                {targetInfo.error && (
                  <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
                    {targetInfo.error}
                  </p>
                )}
                {metadataLoading && (
                  <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
                    Loading table metadata…
                  </p>
                )}
                {metadataError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    Metadata unavailable: {metadataError}
                  </p>
                )}
                {namesUnavailable && (
                  <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
                    Some table names could not be loaded; showing logical names.
                  </p>
                )}
                <Button
                  size="sm"
                  disabled={metadataLoading || !!targetInfo.error}
                  variant="ghost"
                  onClick={() => {
                    setMetadata(null)
                    setMetadataRevision((previous) => previous + 1)
                  }}
                >
                  Reload metadata
                </Button>
              </div>
              <Tabs label="Query builder sections" tabs={builderTabs} active={tab} onChange={setTab}>
                {tab === 'columns' && (
                  <div className="space-y-3">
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
                            <option key={name} value={name}>
                              {columnText(name)}
                            </option>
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
                  </div>
                )}
                {tab === 'filters' && (
                  <div className="space-y-3">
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
                            <option key={name} value={name}>
                              {columnText(name)}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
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
                    </div>
                    <Button
                      size="sm"
                      disabled={!currentMetadata || metadataLoading || !filterColumn}
                      variant="secondary"
                      onClick={() => edit(() => addCondition(xml, target, filterColumn, operator, value))}
                    >
                      Add filter
                    </Button>
                  </div>
                )}
                {tab === 'related' && (
                  <div className="space-y-3">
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
                              {tableText(
                                item.ReferencingEntity === currentMetadata.base ? item.ReferencedEntity : item.ReferencingEntity
                              )}{' '}
                              — {item.SchemaName}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    {relatedName && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">Related table: {tableText(relatedName)}</p>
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
                  </div>
                )}
              </Tabs>
            </fieldset>
          </aside>
        </div>
      </div>
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  )
}

const railPanel = 'rounded-xl bg-white p-5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700'

/** Icon-only state action. A disabled button can't show a tooltip, so the hint sits on a wrapper. */
function StateAction({
  label,
  hint,
  count,
  disabled,
  onClick,
  children
}: {
  label: string
  hint: string
  count: number
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <span title={disabled && hint ? hint : label} className="inline-flex">
      <Button size="sm" variant="secondary" aria-label={label} disabled={disabled} onClick={onClick} className="relative">
        {children}
        {count > 0 && (
          <span aria-hidden className="text-[11px] tabular-nums">
            {count}
          </span>
        )}
      </Button>
    </span>
  )
}

function formatSafe(xml: string) {
  try {
    return formatFetchXml(xml)
  } catch {
    return xml
  }
}
