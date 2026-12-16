// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { isRemovable, nodeAt, parseFetchTree, removeNode, targetKeyFor, updateNodeAttributes } from './fetchTreeModel'

const xml = `<fetch>
  <entity name="account">
    <attribute name="name"/>
    <filter type="and">
      <condition attribute="name" operator="eq" value="A"/>
    </filter>
    <link-entity name="contact" from="parentcustomerid" to="accountid" alias="related1" link-type="inner">
      <attribute name="fullname"/>
    </link-entity>
  </entity>
</fetch>`

describe('FetchXML tree', () => {
  it('parses elements into a path-addressed tree', () => {
    const tree = parseFetchTree(xml)
    expect(tree.tag).toBe('fetch')
    const entity = tree.children[0]
    expect(entity).toMatchObject({ tag: 'entity', path: [0], attributes: { name: 'account' } })
    expect(entity.children.map((child) => child.tag)).toEqual(['attribute', 'filter', 'link-entity'])
    expect(nodeAt(tree, [0, 1, 0])).toMatchObject({ tag: 'condition', attributes: { value: 'A' } })
    expect(targetKeyFor(entity)).toBe('')
    expect(targetKeyFor(entity.children[2])).toBe('related1')
    expect(targetKeyFor(entity.children[0])).toBeUndefined()
    expect(() => parseFetchTree('<fetch><entity name="account"></fetch>')).toThrow('well-formed')
  })

  it('removes nodes, prunes emptied filters and guards the root and base table', () => {
    const tree = parseFetchTree(xml)
    expect(isRemovable(tree)).toBe(false)
    expect(isRemovable(tree.children[0])).toBe(false)
    expect(isRemovable(tree.children[0].children[0])).toBe(true)
    const pruned = removeNode(xml, [0, 1, 0])
    expect(pruned).not.toContain('<filter')
    expect(pruned).toContain('<link-entity')
    expect(removeNode(xml, [0, 2])).not.toContain('contact')
    expect(() => removeNode(xml, [])).toThrow('cannot be removed')
    expect(() => removeNode(xml, [0])).toThrow('cannot be removed')
    expect(() => removeNode(xml, [0, 9])).toThrow('no longer exists')
  })

  it('updates only allow-listed attributes with validation', () => {
    const updated = updateNodeAttributes(xml, [0, 1, 0], { operator: 'like', value: '%Contoso%' })
    expect(updated).toContain('operator="like" value="%Contoso%"')
    expect(updateNodeAttributes(xml, [0, 1, 0], { operator: 'null' })).not.toContain('value="A"')
    expect(updateNodeAttributes(xml, [0, 2], { 'link-type': 'outer', alias: 'c' })).toContain('alias="c" link-type="outer"')
    expect(updateNodeAttributes(xml, [], { top: '10' })).toContain('<fetch top="10">')
    expect(updateNodeAttributes(updateNodeAttributes(xml, [], { top: '10' }), [], { top: '' })).toContain('<fetch>')
    expect(() => updateNodeAttributes(xml, [0], { name: 'contact' })).toThrow('cannot be edited')
    expect(() => updateNodeAttributes(xml, [0, 0], { name: 'bad name' })).toThrow('valid logical name')
    expect(() => updateNodeAttributes(xml, [0, 0], { name: '' })).toThrow('needs a column name')
    expect(() => updateNodeAttributes(xml, [0, 1], { type: 'xor' })).toThrow('valid type')
    expect(() => updateNodeAttributes(xml, [], { top: '-1' })).toThrow('positive')
  })
})
