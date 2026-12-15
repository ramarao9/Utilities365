// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { formatFetchXml } from './formatFetchXml'

describe('FetchXML formatting', () => {
  it('formats without changing attribute order, quotes, comments, namespaces or declarations', () => {
    const xml = `<?xml version="1.0"?><!--comment--><fetch xmlns:x="urn:x" top='2'><entity name="account"><x:item second="2" first="a &amp; b"/></entity></fetch>`
    expect(formatFetchXml(xml)).toBe(
      `<?xml version="1.0"?>\n<!--comment-->\n<fetch xmlns:x="urn:x" top='2'>\n  <entity name="account">\n    <x:item second="2" first="a &amp; b"/>\n  </entity>\n</fetch>\n`
    )
  })

  it('preserves mixed text content and value whitespace', () => {
    const xml =
      '<fetch><entity name="account"><filter><condition><value> A &amp; B </value><value>x<em/> y</value><value>   </value><value></value></condition></filter></entity></fetch>'
    const output = formatFetchXml(xml)
    const source = new DOMParser().parseFromString(xml, 'application/xml')
    const result = new DOMParser().parseFromString(output, 'application/xml')
    expect(Array.from(result.querySelectorAll('value'), (value) => value.textContent)).toEqual(
      Array.from(source.querySelectorAll('value'), (value) => value.textContent)
    )
    expect(output).toContain('<value>x<em/> y</value>')
    expect(formatFetchXml(output)).toBe(output)
  })

  it('reports unsupported or malformed XML without rewriting it', () => {
    expect(() => formatFetchXml('<fetch>')).toThrow('well-formed')
    expect(() => formatFetchXml('<fetch xml:space="preserve"/>')).toThrow('xml:space')
    expect(() => formatFetchXml('<fetch><![CDATA[x]]></fetch>')).toThrow('CDATA')
    expect(() => formatFetchXml('<!DOCTYPE fetch><fetch/>')).toThrow('document type')
  })
})
