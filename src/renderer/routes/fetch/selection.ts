import { fetchEntityName } from '@/lib/fetchPreview'

export function hasBaseIdProjection(xml: string, primaryId: string): boolean {
  try {
    fetchEntityName(xml)
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement
    const enabled = (name: string) => {
      const value = root.getAttribute(name)?.toLowerCase()
      return value !== undefined && !['false', '0'].includes(value)
    }
    if (enabled('distinct') || enabled('aggregate')) return false
    const entity = Array.from(root.children).find((child) => child.tagName === 'entity')!
    if (
      Array.from(entity.querySelectorAll('[alias]')).some(
        (child) => child.getAttribute('alias')?.toLowerCase() === primaryId.toLowerCase()
      )
    )
      return false
    const attributes = Array.from(entity.children).filter((child) => child.tagName === 'attribute')
    return (
      Array.from(entity.children).some((child) => child.tagName === 'all-attributes') ||
      attributes.length === 0 ||
      attributes.some((child) => child.getAttribute('name') === primaryId && !child.hasAttribute('alias'))
    )
  } catch {
    return false
  }
}
