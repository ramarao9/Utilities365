import { describe, expect, it } from 'vitest'
import { limitCliResult } from './limitResults'

describe('CLI result limit', () => {
  it.each([0, 100, 101])('limits a table with %i rows', (count) => {
    const result = limitCliResult({ data: Array.from({ length: count }, (_, id) => ({ id })) })
    expect((result.value as { data: unknown[] }).data).toHaveLength(Math.min(count, 100))
    expect(result.truncated).toBe(count > 100)
  })

  it('limits nested and sibling arrays across the whole result', () => {
    const result = limitCliResult({ first: Array(70).fill(1), nested: { second: Array(40).fill(2) } })
    expect(result.value).toEqual({ first: Array(70).fill(1), nested: { second: Array(30).fill(2) } })
    expect(result.truncated).toBe(true)
  })

  it('limits root JSON arrays and preserves the original response', () => {
    const original = Array.from({ length: 101 }, (_, id) => ({ id }))
    const result = limitCliResult(original)
    expect(result.value).toEqual(original.slice(0, 100))
    expect(original).toHaveLength(101)
    expect(result.truncated).toBe(true)
  })
})
