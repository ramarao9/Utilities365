import { retrieveEntity } from '@/lib/dataverse'

export function friendlyTableName(logicalName: string, label?: string | null): string {
  const display = label?.trim()
  return display && display.toLowerCase() !== logicalName.toLowerCase() ? `${display} (${logicalName})` : logicalName
}

export async function fetchFriendlyNames(names: string[]): Promise<{ labels: Record<string, string>; unavailable: boolean }> {
  const unique = [...new Set(names)]
  const results = await Promise.allSettled(
    unique.map(async (name) => {
      if (!/^[a-z][a-z0-9_]*$/i.test(name)) throw new Error('Invalid table logical name.')
      return retrieveEntity(`LogicalName='${name}'`, ['LogicalName', 'DisplayName'])
    })
  )
  const labels: Record<string, string> = {}
  let unavailable = false
  for (let i = 0; i < unique.length; i++) {
    const result = results[i]
    if (result.status === 'rejected') {
      unavailable = true
      continue
    }
    const value = result.value as { DisplayName?: { UserLocalizedLabel?: { Label?: string } } } | null | undefined
    const label = value?.DisplayName?.UserLocalizedLabel?.Label
    if (label) labels[unique[i]] = label
  }
  return { labels, unavailable }
}
