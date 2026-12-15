type Token = {
  text: string
  kind: 'open' | 'close' | 'empty' | 'other'
  parent: number | null
  containing: number | null
  mixed: boolean
  hasElement: boolean
}

/** Reindent element-only content without serializing or rewriting the original XML tokens. */
export function formatFetchXml(xml: string): string {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml')
  if (parsed.querySelector('parsererror')) throw new Error('FetchXML is not well-formed XML.')
  if (parsed.doctype || /<!DOCTYPE/i.test(xml)) throw new Error('Formatting does not support document type declarations.')
  if (/\bxml:space\s*=/.test(xml)) {
    throw new Error('Formatting does not support xml:space; remove it only if whitespace is insignificant.')
  }
  if (xml.includes('<![CDATA[')) throw new Error('Formatting does not support CDATA sections; edit them manually.')

  const expression = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(?:[^<>"']|"[^"]*"|'[^']*')*>/g
  const tokens: Token[] = []
  const gaps: string[] = []
  const stack: number[] = []
  let end = 0
  for (const match of xml.matchAll(expression)) {
    const gap = xml.slice(end, match.index)
    const parent = stack.at(-1) ?? null
    if (parent !== null && gap.trim()) tokens[parent].mixed = true
    gaps.push(gap)
    const text = match[0]
    const kind = text.startsWith('</')
      ? 'close'
      : text.startsWith('<?') || text.startsWith('<!--')
        ? 'other'
        : /\/\s*>$/.test(text)
          ? 'empty'
          : 'open'
    if (parent !== null && (kind === 'open' || kind === 'empty')) tokens[parent].hasElement = true
    if (parent !== null && kind === 'close' && !tokens[parent].hasElement) tokens[parent].mixed = true
    if (kind === 'close') stack.pop()
    const tokenParent = kind === 'close' ? (stack.at(-1) ?? null) : parent
    tokens.push({ text, kind, parent: tokenParent, containing: parent, mixed: false, hasElement: false })
    if (kind === 'open') stack.push(tokens.length - 1)
    end = match.index! + text.length
  }
  if (xml.slice(end).trim()) throw new Error('Formatting encountered unsupported content.')
  const preserve = (index: number | null): boolean => {
    while (index !== null) {
      if (tokens[index].mixed) return true
      index = tokens[index].parent
    }
    return false
  }
  let depth = 0
  let result = ''
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.kind === 'close') depth--
    const gap = gaps[i]
    result += preserve(token.containing) ? gap : (i ? '\n' : '') + '  '.repeat(depth)
    result += token.text
    if (token.kind === 'open') depth++
  }
  return result + '\n'
}
