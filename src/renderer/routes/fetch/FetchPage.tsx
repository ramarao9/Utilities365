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
import {
  addColumns,
  addCondition,
  addFilterGroup,
  addRelationship,
  aliasProblem,
  fetchTargets,
  listFilterGroups,
  pathKey,
  prepareViewFetch,
  selectedColumns,
  starterFetch,
  uniqueAlias,
  type FetchTarget,
  type LinkType,
  type Relationship,
  type RelationshipDirection
} from './guidedFetch'
import { conditionOperators, operatorGroups, operatorKind, operatorLabel } from './operators'
import { fetchTableViews, viewKey, type TableView } from './views'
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
import { ColumnPicker } from './ColumnPicker'
import { RelatedTables, type RelatedMode } from './RelatedTables'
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
import { idOnlyColumns, resultColumns } from './resultColumns'
import { AiAssistPanel } from './ai/AiAssistPanel'

type Metadata = {
  target: string
  targetKey: string
  base: string
  attributes: string[]
  labels: Record<string, string>
  relationships: MetadataRelationship[]
}
/** A relationship of the Apply-to table, tagged with the side that table is on. */
type MetadataRelationship = Relationship & { direction: RelationshipDirection; key: string }
type LoadedView = { table: string; key: string; name: string; xml: string }

/** The table a relationship joins to, seen from the table it is joined from. */
const relatedTable = (item: MetadataRelationship) =>
  item.direction === 'many-to-one' ? item.ReferencedEntity : item.ReferencingEntity
type BuilderTab = 'columns' | 'filters' | 'related'
type MainTab = 'xml' | 'results'

const initialXml = '<fetch>\n  <entity name="account">\n    <attribute name="name" />\n  </entity>\n</fetch>'
const builderTabs: { id: BuilderTab; label: string }[] = [
  { id: 'columns', label: 'Columns' },
  { id: 'filters', label: 'Filters' },
  { id: 'related', label: 'Related tables' }
]
const nameModeKey = 'u365.queryStudio.nameMode'
const showIdKey = 'u365.queryStudio.showRecordId'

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
  const [showId, setShowIdState] = useState(() => {
    try {
      return localStorage.getItem(showIdKey) === 'true'
    } catch {
      return false
    }
  })
  const [target, setTarget] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  const [namesUnavailable, setNamesUnavailable] = useState(false)
  const [columnLabels, setColumnLabels] = useState<AttributeLabels>({})
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [metadataLoading, setMetadataLoading] = useState(false)
  const [metadataError, setMetadataError] = useState('')
  const [metadataRevision, setMetadataRevision] = useState(0)
  const [filterColumn, setFilterColumn] = useState('')
  const [operator, setOperator] = useState('eq')
  const [value, setValue] = useState('')
  const [filterGroup, setFilterGroup] = useState('')
  const [relationship, setRelationship] = useState('')
  const [relationshipSearch, setRelationshipSearch] = useState('')
  const [alias, setAlias] = useState('')
  const [linkType, setLinkType] = useState<LinkType>('outer')
  const [relatedMode, setRelatedMode] = useState<RelatedMode>('columns')
  const [views, setViews] = useState<{ table: string; list: TableView[]; warning: string } | null>(null)
  const [viewsLoading, setViewsLoading] = useState(false)
  const [viewsError, setViewsError] = useState('')
  const [loadedView, setLoadedView] = useState<LoadedView | null>(null)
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
  const setShowId = (show: boolean) => {
    setShowIdState(show)
    try {
      localStorage.setItem(showIdKey, String(show))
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
          targets: [{ key: '', name: fetchEntityName(xml), parentKey: null, depth: 0 }] as FetchTarget[],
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
  const selectedRelationship = currentMetadata?.relationships.find((item) => item.key === relationship)
  const relatedName = selectedRelationship ? relatedTable(selectedRelationship) : undefined
  const activeView = loadedView && loadedView.table === baseName ? loadedView : null
  const tableViews = views && views.table === baseName ? views : null
  const takenAliases = targets.filter((item) => item.key).map((item) => item.key)
  const aliasError = selectedRelationship ? aliasProblem(alias, takenAliases) : ''
  const groupInfo = useMemo(() => {
    try {
      return listFilterGroups(xml, target)
    } catch {
      return []
    }
  }, [xml, target])
  const columnInfo = useMemo(() => {
    try {
      return selectedColumns(xml, target)
    } catch {
      return { all: false, names: new Set<string>() }
    }
  }, [xml, target])
  /** The group new conditions go into: the chosen one while it exists, else the first top-level group. */
  const activeGroup = groupInfo.find((item) => item.key === filterGroup) ?? groupInfo[0]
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
    return [...new Set(currentMetadata.relationships.map(relatedTable).filter(Boolean))].sort().join(',')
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
              `LogicalName='${selectedTargetName}'`,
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
          const tag = (direction: RelationshipDirection) => (item: Relationship) => ({
            ...item,
            direction,
            key: `${direction}:${item.SchemaName}`
          })
          const relationships: MetadataRelationship[] = [
            ...(data.ManyToOneRelationships ?? []).map(tag('many-to-one')),
            ...(data.OneToManyRelationships ?? []).map(tag('one-to-many'))
          ]
          setMetadata({
            target: selectedTargetName,
            targetKey: target,
            base: baseName,
            attributes: columns,
            labels,
            relationships
          })
          setFilterColumn(columns[0] ?? '')
          setRelationship('')
          setAlias('')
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

  useEffect(() => {
    let active = true
    if (!baseName || views?.table === baseName) return
    const timer = setTimeout(() => {
      setViewsLoading(true)
      setViewsError('')
      void Promise.resolve()
        .then(() => fetchTableViews(baseName))
        .then((result) => {
          if (active) setViews({ table: baseName, list: result.views, warning: result.warning })
        })
        .catch((err: unknown) => {
          if (active) setViewsError(err instanceof Error ? err.message : 'Views could not be loaded.')
        })
        .finally(() => {
          if (active) setViewsLoading(false)
        })
    }, 400)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [baseName, views?.table])

  /** Table text honouring the name toggle. */
  const tableText = (name: string) => (nameMode === 'friendly' ? friendlyTableName(name, names[name]) : name)
  const columnLabel = (table: string, name: string) =>
    (currentMetadata?.target === table ? currentMetadata.labels[name] : undefined) ?? columnLabels[table]?.[name]
  const columnText = (name: string) => columnOptionLabel(name, currentMetadata?.labels[name], nameMode)
  /** Plain-language relationship label, e.g. `Contact (contact) — via Primary Contact (primarycontactid)`. */
  const relationshipLabel = (item: MetadataRelationship) => {
    const lookupTable = item.ReferencingEntity
    const lookup = item.ReferencingAttribute
    const lookupText = lookup ? columnOptionLabel(lookup, columnLabel(lookupTable, lookup), nameMode) : item.SchemaName
    return item.direction === 'many-to-one'
      ? `${tableText(relatedTable(item))} — via ${lookupText}`
      : `${tableText(relatedTable(item))} — via its ${lookupText}`
  }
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
    setFilterColumn('')
    setOperator('eq')
    setValue('')
    setFilterGroup('')
    setRelationship('')
    setRelationshipSearch('')
    setAlias('')
  }

  const selectTarget = (key: string) => {
    setMetadata(null)
    setFilterColumn('')
    setOperator('eq')
    setValue('')
    setFilterGroup('')
    setRelationship('')
    setRelationshipSearch('')
    setAlias('')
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
    startQuery(next, null)
    setMessage(`Started a new query for ${table.label}.`)
  }

  /** Replaces the whole query (new table, view or blank query) and clears everything derived from the old one. */
  const startQuery = (next: string, view: LoadedView | null) => {
    starterXml.current = next
    resetBuilder()
    // resetBuilder drops metadata; when the table is unchanged nothing else would trigger a reload.
    setMetadataRevision((previous) => previous + 1)
    setXml(next)
    setLoadedView(view)
    setTreeSelection(null)
    clearResults()
    setMainTab('xml')
    setError('')
  }

  const selectView = (key: string) => {
    if (!baseName || key === activeView?.key) return
    const edited = xml.trim() !== '' && xml !== starterXml.current
    try {
      if (!key) {
        const table = tables?.find((item) => item.logicalName === baseName)
        const next = starterFetch(baseName, table?.primaryId, table?.primaryName)
        if (edited && !window.confirm('Start a new query? This clears the current FetchXML query.')) return
        startQuery(next, null)
        setMessage(`Started a new query for ${baseTableLabel}.`)
        return
      }
      const found = views?.list.find((item) => viewKey(item) === key)
      if (!found) throw new Error('That view is no longer available.')
      if (edited && !window.confirm(`Load the view "${found.name}"? This replaces the current FetchXML query.`)) return
      const next = formatFetchXml(prepareViewFetch(found.fetchXml))
      startQuery(next, { table: baseName, key, name: found.name, xml: next })
      setMessage(`Loaded the view "${found.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load that view.')
    }
  }

  const edit = (operation: (current: Metadata) => string): boolean => {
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
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not edit FetchXML.')
      return false
    }
  }

  const selectTreeNode = (node: FetchNode) => {
    setTreeSelection({ path: node.path, tag: node.tag })
    let key = targetKeyFor(node)
    if (node.tag === 'filter' && treeInfo.tree) {
      // A filter belongs to the nearest table above it; aim the Filters tab at that table and group.
      for (let depth = node.path.length - 1; depth >= 0 && key === undefined; depth--) {
        const owner = nodeAt(treeInfo.tree, node.path.slice(0, depth))
        if (owner) key = targetKeyFor(owner)
      }
    }
    if (key !== undefined && key !== target && !targetInfo.error && targets.some((item) => item.key === key)) selectTarget(key)
    if (node.tag === 'filter') {
      setFilterGroup(pathKey(node.path))
      setTab('filters')
    }
  }

  const pickRelationship = (key: string) => {
    setRelationship(key)
    const found = currentMetadata?.relationships.find((item) => item.key === key)
    setAlias(found ? uniqueAlias(relatedTable(found), takenAliases) : '')
  }

  const addJoin = () => {
    const found = selectedRelationship
    if (!found || aliasError) return
    const joined = alias.trim()
    const added = edit(() =>
      addRelationship(xml, found, { parentKey: target, direction: found.direction, alias: joined, linkType })
    )
    if (!added) return
    selectTarget(joined)
    setRelatedMode('columns')
    setMessage(`Joined ${tableText(relatedTable(found))} as "${joined}". Pick its columns below or join another table from it.`)
  }

  const addGroup = (type: 'and' | 'or') => {
    let created: number[] = []
    const added = edit(() => {
      const result = addFilterGroup(xml, target, type, activeGroup?.path)
      created = result.path
      return result.xml
    })
    if (added) {
      setFilterGroup(pathKey(created))
      setMessage(`Added an ${type.toUpperCase()} group. New conditions go into it.`)
    }
  }

  const columnPicker = (
    <ColumnPicker
      key={`${baseName ?? ''}|${target}`}
      columns={currentMetadata?.attributes ?? []}
      label={columnText}
      inQuery={columnInfo.names}
      allColumns={columnInfo.all}
      disabled={!currentMetadata || metadataLoading}
      emptyText={metadataLoading ? 'Loading columns…' : 'Metadata unavailable.'}
      onAdd={(names) => {
        const added = edit(() => addColumns(xml, target, names))
        if (added) setMessage(names.length === 1 ? 'Added 1 column.' : `Added ${names.length} columns.`)
        return added
      }}
    />
  )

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
          setCapability({ supported: false, reason: 'Primary ID metadata changed; run the query again.' })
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
  const idColumn = preview?.uniqueidattribute
  const tableColumns = useMemo(() => (preview ? resultColumns(previewXml, preview.data) : []), [preview, previewXml])
  const idColumns = useMemo(() => {
    const ids = preview ? idOnlyColumns(tableColumns, preview.data) : new Set<string>()
    if (idColumn) ids.add(idColumn)
    return ids
  }, [preview, tableColumns, idColumn])
  const hiddenColumns = showId ? undefined : idColumns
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
      setCapability({ supported: false, reason: 'Run the query again before changing states; the displayed data may be stale.' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'State change failed.')
      setCapability({ supported: false, reason: 'Run the query again before changing states; the displayed data may be stale.' })
    } finally {
      finish()
    }
  }

  /** Friendly names of the tables and columns in the query, for Local AI explanations. */
  const explainLabels = useMemo(() => {
    const result: Record<string, string> = {}
    for (const name of treeTables) {
      if (names[name]) result[name] = names[name]
      for (const [column, label] of Object.entries(columnLabels[name] ?? {})) result[`${name}.${column}`] = label
    }
    return result
  }, [treeTables, names, columnLabels])
  const mainTabs: { id: MainTab; label: string }[] = [
    { id: 'xml', label: 'FetchXML' },
    { id: 'results', label: 'Results' }
  ]

  return (
    <div className="flex flex-col gap-5 p-6 lg:h-full lg:min-h-0">
      <header className="shrink-0">
        <h1 className="text-xl font-semibold tracking-tight">Query Studio</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Build, preview, count and export FetchXML queries.</p>
      </header>
      <section
        aria-label="Query scope"
        className="grid shrink-0 gap-4 rounded-xl bg-white p-4 ring-1 ring-slate-200 md:grid-cols-2 dark:bg-slate-900 dark:ring-slate-700"
      >
        <div className="min-w-0 space-y-1">
          <Field label="Table">
            {(id) => <TablePicker id={id} tables={tables} current={baseTableLabel} disabled={busy} onPick={switchTable} />}
          </Field>
          {tablesUnavailable && (
            <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
              Table list unavailable; edit the XML to change tables.
            </p>
          )}
        </div>
        <div className="min-w-0 space-y-1">
          <Field label="View">
            {(id) => (
              <div className="flex items-center gap-2">
                <Select
                  id={id}
                  value={activeView?.key ?? ''}
                  disabled={busy || !baseName}
                  onChange={(event) => selectView(event.target.value)}
                  className="min-w-0 flex-1"
                >
                  <option value="">[New query]</option>
                  {!!tableViews?.list.some((item) => item.kind === 'system') && (
                    <optgroup label="System views">
                      {tableViews.list
                        .filter((item) => item.kind === 'system')
                        .map((item) => (
                          <option key={viewKey(item)} value={viewKey(item)}>
                            {item.name}
                            {item.isDefault ? ' (default)' : ''}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {!!tableViews?.list.some((item) => item.kind === 'personal') && (
                    <optgroup label="Personal views">
                      {tableViews.list
                        .filter((item) => item.kind === 'personal')
                        .map((item) => (
                          <option key={viewKey(item)} value={viewKey(item)}>
                            {item.name}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </Select>
                {activeView && formattedXml !== activeView.xml && (
                  <span
                    title="The query has changed since this view was loaded. The saved view itself is not changed."
                    className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
                  >
                    Modified
                  </span>
                )}
              </div>
            )}
          </Field>
          {viewsLoading && (
            <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
              Loading views…
            </p>
          )}
          {viewsError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              Views unavailable: {viewsError}
            </p>
          )}
          {tableViews?.warning && (
            <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
              {tableViews.warning}
            </p>
          )}
        </div>
      </section>
      <div
        role="toolbar"
        aria-label="Fetch commands"
        className="sticky top-0 z-10 flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white py-3 dark:border-slate-800 dark:bg-slate-900"
      >
        <Button disabled={busy} onClick={() => void run('preview')}>
          Run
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
      <AiAssistPanel
        table={baseName}
        tableLabel={baseTableLabel}
        xml={xml}
        labels={explainLabels}
        disabled={busy}
        onApply={(next) => {
          // A generated query is a new query: it may switch tables, so reset what depends on the old one.
          setLoadedView(null)
          applyXml(next, 'Applied the AI-generated query. Review it, then Run.')
          setMainTab('xml')
        }}
      />
      <div className="grid gap-5 lg:min-h-[36rem] lg:flex-1 lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1fr)_24rem_24rem]">
        <div className="flex min-w-0 flex-col gap-4 lg:min-h-0">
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
            <div role="status" className="max-h-32 shrink-0 space-y-1 overflow-auto text-sm">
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
          <Tabs
            label="Query and results"
            tabs={mainTabs}
            active={mainTab}
            onChange={setMainTab}
            className="flex min-h-[24rem] flex-col lg:min-h-0 lg:flex-1"
            panelClassName="flex min-h-0 flex-1 flex-col"
          >
            {mainTab === 'xml' && (
              <Field label="FetchXML" className="flex min-h-0 flex-1 flex-col">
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
                    className={`${inputClass} min-h-0 flex-1 resize-none font-mono`}
                    spellCheck={false}
                  />
                )}
              </Field>
            )}
            {mainTab === 'results' &&
              (preview ? (
                <section aria-label="Preview results" className="flex min-h-0 flex-1 flex-col gap-2">
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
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
                    {view === 'table' && idColumns.size > 0 && (
                      <label
                        title="Show columns that hold only record IDs (GUIDs), such as the record's own ID and lookup IDs."
                        className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                      >
                        <input
                          type="checkbox"
                          className="size-3.5 accent-brand-600"
                          checked={showId}
                          onChange={(event) => setShowId(event.target.checked)}
                        />
                        Show IDs
                      </label>
                    )}
                    {stale && (
                      <span
                        role="status"
                        title="The query has changed since these results were loaded. Run the query to refresh them."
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
                    <div className="min-h-0 flex-1">
                      <TerminalOutput
                        output={{ type: CliResponseType.Table, response: preview, message: '', success: true }}
                        appearance="surface"
                        fill
                        hiddenColumns={hiddenColumns}
                        columns={tableColumns}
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
                        <p className="shrink-0 text-xs text-slate-500 dark:text-slate-400">JSON always shows logical names.</p>
                      )}
                      <pre className="min-h-0 flex-1 overflow-auto rounded-md bg-white p-3 text-xs text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                        {JSON.stringify(preview.data, null, 2)}
                      </pre>
                    </>
                  )}
                </section>
              ) : (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">Run the query to see results.</p>
              ))}
          </Tabs>
        </div>
        <div className="flex min-w-0 flex-col gap-5 lg:min-h-0 2xl:contents">
          <section aria-label="Query structure" className={`${railPanel} lg:max-h-[35%] 2xl:max-h-none`}>
            <h2 className="shrink-0 text-base font-semibold">Query structure</h2>
            <p className="mt-1 mb-3 shrink-0 text-sm text-slate-500 dark:text-slate-400">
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
          <aside aria-label="Query builder" className={`${railPanel} lg:flex-1`}>
            <h2 className="shrink-0 text-base font-semibold">Query builder</h2>
            <p className="mt-1 shrink-0 text-sm text-slate-500 dark:text-slate-400">
              Adds to the XML. Review changes before running.
            </p>
            <fieldset disabled={busy} className="mt-4 flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1">
              <div className="shrink-0 space-y-3">
                <Field label="Apply to">
                  {(id) => (
                    <Select id={id} value={target} onChange={(event) => selectTarget(event.target.value)}>
                      <option value="">{targets[0] ? tableText(targets[0].name) : 'Base table'}</option>
                      {targets
                        .filter((item) => item.key)
                        .map((item) => (
                          <option key={item.key} value={item.key}>
                            {'\u00a0\u00a0'.repeat(item.depth - 1)}
                            {item.depth > 1 ? '↳ ' : ''}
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
              <Tabs
                label="Query builder sections"
                tabs={builderTabs}
                active={tab}
                onChange={setTab}
                className="flex flex-col lg:min-h-0 lg:flex-1"
                panelClassName="lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
              >
                {tab === 'columns' && columnPicker}
                {tab === 'filters' && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Field label="Add to group">
                        {(id) => (
                          <Select
                            id={id}
                            value={activeGroup?.key ?? ''}
                            disabled={!currentMetadata || metadataLoading || !groupInfo.length}
                            onChange={(event) => setFilterGroup(event.target.value)}
                          >
                            {!groupInfo.length && <option value="">New AND group (created on first condition)</option>}
                            {groupInfo.map((group, index) => (
                              <option key={group.key} value={group.key}>
                                {' '.repeat(group.depth)}
                                {group.depth ? '↳ ' : ''}
                                {group.type.toUpperCase()} group {index + 1} · {group.conditions} condition
                                {group.conditions === 1 ? '' : 's'}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      {activeGroup && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500 dark:text-slate-400">Match</span>
                          <SegmentedControl
                            label="Group match type"
                            value={activeGroup.type}
                            disabled={busy}
                            onChange={(type) => {
                              if (type !== activeGroup.type) {
                                updateTreeNode(
                                  { path: activeGroup.path, tag: 'filter', attributes: {}, children: [] },
                                  { type },
                                  `group to ${type.toUpperCase()}`
                                )
                              }
                            }}
                            options={[
                              { value: 'and', label: 'All (AND)' },
                              { value: 'or', label: 'Any (OR)' }
                            ]}
                          />
                        </div>
                      )}
                    </div>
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
                            {operatorGroups.map((group) => (
                              <optgroup key={group} label={group}>
                                {conditionOperators
                                  .filter((item) => item.group === group)
                                  .map((item) => (
                                    <option key={item.value} value={item.value}>
                                      {item.label}
                                    </option>
                                  ))}
                              </optgroup>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label="Filter value">
                        {(id) => (
                          <TextInput
                            id={id}
                            value={operatorKind(operator) === 'none' ? '' : value}
                            type={operatorKind(operator) === 'number' ? 'number' : 'text'}
                            min={operatorKind(operator) === 'number' ? 0 : undefined}
                            placeholder={
                              operatorKind(operator) === 'list'
                                ? 'a, b, c'
                                : operatorKind(operator) === 'none'
                                  ? 'No value needed'
                                  : undefined
                            }
                            onChange={(event) => setValue(event.target.value)}
                            disabled={!currentMetadata || metadataLoading || operatorKind(operator) === 'none'}
                          />
                        )}
                      </Field>
                    </div>
                    {currentMetadata && filterColumn && (
                      <p
                        role="status"
                        aria-label="Condition to add"
                        className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800/50 dark:text-slate-300 dark:ring-slate-700"
                      >
                        <span className="block text-[10px] font-medium tracking-wide text-slate-400 uppercase">
                          Not in the query yet
                        </span>
                        <span className="font-medium text-slate-800 dark:text-slate-100">
                          {columnText(filterColumn)} {operatorLabel(operator)}
                          {operatorKind(operator) === 'none' ? '' : value.trim() ? ` "${value.trim()}"` : ' …'}
                        </span>
                        {' → '}
                        {activeGroup
                          ? `${activeGroup.type.toUpperCase()} group ${groupInfo.indexOf(activeGroup) + 1}`
                          : 'a new AND group'}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={!currentMetadata || metadataLoading || !filterColumn}
                        onClick={() => {
                          const added = edit(() => addCondition(xml, target, filterColumn, operator, value, activeGroup?.path))
                          if (added) {
                            setMessage(`Added condition: ${columnText(filterColumn)} ${operatorLabel(operator)}.`)
                            setValue('')
                          }
                        }}
                      >
                        Add condition
                      </Button>
                      <Button
                        size="sm"
                        disabled={!currentMetadata || metadataLoading}
                        variant="ghost"
                        onClick={() => addGroup('and')}
                      >
                        + AND group
                      </Button>
                      <Button
                        size="sm"
                        disabled={!currentMetadata || metadataLoading}
                        variant="ghost"
                        onClick={() => addGroup('or')}
                      >
                        + OR group
                      </Button>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      New groups go inside the selected group. Select a filter in Query structure to add to it.
                    </p>
                  </div>
                )}
                {tab === 'related' && (
                  <RelatedTables
                    xml={xml}
                    targets={targetInfo.error ? [] : targets}
                    selected={target}
                    onSelect={selectTarget}
                    mode={relatedMode}
                    onModeChange={setRelatedMode}
                    tableText={tableText}
                    disabled={busy}
                    columnPicker={columnPicker}
                    joinForm={
                      <div className="space-y-3">
                        {(currentMetadata?.relationships.length ?? 0) > 10 && (
                          <TextInput
                            aria-label="Search relationships"
                            placeholder="Search relationships…"
                            value={relationshipSearch}
                            onChange={(event) => setRelationshipSearch(event.target.value)}
                          />
                        )}
                        <Field label="Relationship">
                          {(id) => (
                            <Select
                              id={id}
                              value={currentMetadata ? relationship : ''}
                              disabled={!currentMetadata || metadataLoading || !currentMetadata.relationships.length}
                              onChange={(event) => pickRelationship(event.target.value)}
                            >
                              <option value="">
                                {currentMetadata?.relationships.length ? 'Choose a related table…' : 'No relationships available'}
                              </option>
                              {(['many-to-one', 'one-to-many'] as const).map((direction) => {
                                const search = relationshipSearch.trim().toLowerCase()
                                const items = (currentMetadata?.relationships ?? [])
                                  .filter((item) => item.direction === direction)
                                  .map((item) => ({ item, label: relationshipLabel(item) }))
                                  .filter(
                                    ({ item, label }) =>
                                      !search || item.key === relationship || label.toLowerCase().includes(search)
                                  )
                                  .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
                                if (!items.length) return null
                                return (
                                  <optgroup
                                    key={direction}
                                    label={
                                      direction === 'many-to-one'
                                        ? 'Lookups on this table (N:1)'
                                        : 'Tables that look up to this one (1:N)'
                                    }
                                  >
                                    {items.map(({ item, label }) => (
                                      <option key={item.key} value={item.key}>
                                        {label}
                                      </option>
                                    ))}
                                  </optgroup>
                                )
                              })}
                            </Select>
                          )}
                        </Field>
                        {selectedRelationship && (
                          <>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {selectedRelationship.direction === 'many-to-one'
                                ? `Each ${tableText(selectedRelationship.ReferencingEntity)} row is matched to the ${tableText(selectedRelationship.ReferencedEntity)} it points to.`
                                : `Each ${tableText(selectedRelationship.ReferencedEntity)} row is matched to the ${tableText(selectedRelationship.ReferencingEntity)} rows that point to it (one result row per match).`}
                            </p>
                            <Field label="Alias" error={aliasError || undefined}>
                              {(id) => (
                                <TextInput
                                  id={id}
                                  value={alias}
                                  spellCheck={false}
                                  className="font-mono"
                                  onChange={(event) => setAlias(event.target.value)}
                                />
                              )}
                            </Field>
                            <div className="space-y-1">
                              <span className="text-sm font-medium">Join type</span>
                              <div>
                                <SegmentedControl
                                  label="Join type"
                                  value={linkType}
                                  disabled={busy}
                                  onChange={setLinkType}
                                  options={[
                                    { value: 'outer', label: 'Outer' },
                                    { value: 'inner', label: 'Inner' }
                                  ]}
                                />
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {linkType === 'outer'
                                  ? 'Outer keeps every row, even when there is no related row.'
                                  : 'Inner keeps only rows that have a related row.'}
                              </p>
                            </div>
                          </>
                        )}
                        <Button
                          size="sm"
                          disabled={!currentMetadata || metadataLoading || !selectedRelationship || !!aliasError}
                          variant="secondary"
                          onClick={addJoin}
                        >
                          Add related table
                        </Button>
                      </div>
                    }
                  />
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

const railPanel =
  'flex min-w-0 flex-col rounded-xl lg:min-h-0 bg-white p-5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700'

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
