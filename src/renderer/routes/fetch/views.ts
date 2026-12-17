import { retrieveMultiple } from '@/lib/dataverse'

export type TableView = {
  id: string
  name: string
  kind: 'system' | 'personal'
  isDefault: boolean
  fetchXml: string
}

type ViewRow = {
  savedqueryid?: string
  userqueryid?: string
  name?: string
  fetchxml?: string | null
  isdefault?: boolean
}

const byName = (a: TableView, b: TableView) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

/**
 * Active public (system) views and the personal views the signed-in user can read for a table.
 * Dataverse security trims personal views to those the user owns or that were shared with them.
 * Personal views are optional: if they can't be read, system views are still returned with a warning.
 */
export async function fetchTableViews(table: string): Promise<{ views: TableView[]; warning: string }> {
  if (!/^[a-z][a-z0-9_]*$/i.test(table)) throw new Error('Invalid table logical name.')
  const filter = `returnedtypecode eq '${table}' and querytype eq 0 and statecode eq 0 and fetchxml ne null`
  const [system, personal] = await Promise.allSettled([
    retrieveMultiple({ collection: 'savedqueries', select: ['savedqueryid', 'name', 'fetchxml', 'isdefault'], filter }),
    retrieveMultiple({ collection: 'userqueries', select: ['userqueryid', 'name', 'fetchxml'], filter })
  ])
  if (system.status === 'rejected' && personal.status === 'rejected') throw system.reason
  const rows = (result: PromiseSettledResult<{ value?: unknown }>) =>
    result.status === 'fulfilled' ? ((result.value.value ?? []) as ViewRow[]) : []

  const systemViews = rows(system)
    .filter((row) => row.savedqueryid && row.name && row.fetchxml)
    .map<TableView>((row) => ({
      id: row.savedqueryid!,
      name: row.name!,
      kind: 'system',
      isDefault: row.isdefault === true,
      fetchXml: row.fetchxml!
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || byName(a, b))
  const personalViews = rows(personal)
    .filter((row) => row.userqueryid && row.name && row.fetchxml)
    .map<TableView>((row) => ({
      id: row.userqueryid!,
      name: row.name!,
      kind: 'personal',
      isDefault: false,
      fetchXml: row.fetchxml!
    }))
    .sort(byName)

  const warning =
    system.status === 'rejected'
      ? 'System views could not be loaded.'
      : personal.status === 'rejected'
        ? 'Personal views could not be loaded.'
        : ''
  return { views: [...systemViews, ...personalViews], warning }
}

export const viewKey = (view: Pick<TableView, 'kind' | 'id'>) => `${view.kind}:${view.id}`
