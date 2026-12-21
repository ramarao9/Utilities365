import { describe, expect, it } from 'vitest'
import { isLoopbackHost, normalizeAiBaseUrl, originOf } from './endpoint'

describe('isLoopbackHost', () => {
  it('accepts localhost, 127.0.0.0/8 and ::1', () => {
    for (const host of ['localhost', 'LOCALHOST', '127.0.0.1', '127.1.2.3', '[::1]', '::1']) {
      expect(isLoopbackHost(host)).toBe(true)
    }
  })

  it('rejects remote hosts and look-alikes', () => {
    for (const host of [
      '10.0.0.5',
      '192.168.1.2',
      'localhost.evil.com',
      '127.0.0.1.nip.io',
      '128.0.0.1',
      '127.0.0.256',
      'example.com',
      '0.0.0.0'
    ]) {
      expect(isLoopbackHost(host)).toBe(false)
    }
  })
})

describe('normalizeAiBaseUrl', () => {
  it('adds /v1 when only an origin is given and trims trailing slashes', () => {
    expect(normalizeAiBaseUrl('http://127.0.0.1:5273')).toBe('http://127.0.0.1:5273/v1')
    expect(normalizeAiBaseUrl(' http://localhost:11434/v1/ ')).toBe('http://localhost:11434/v1')
    expect(normalizeAiBaseUrl('http://[::1]:1234/v1')).toBe('http://[::1]:1234/v1')
  })

  it('accepts a pasted chat completions URL', () => {
    expect(normalizeAiBaseUrl('http://127.0.0.1:5273/v1/chat/completions')).toBe('http://127.0.0.1:5273/v1')
  })

  it('rejects non-loopback hosts, credentials, other schemes and query strings', () => {
    expect(() => normalizeAiBaseUrl('http://10.0.0.5:5273/v1')).toThrow(/this computer/)
    expect(() => normalizeAiBaseUrl('https://localhost.evil.com/v1')).toThrow(/this computer/)
    expect(() => normalizeAiBaseUrl('http://user:pw@localhost:5273/v1')).toThrow(/user name/)
    expect(() => normalizeAiBaseUrl('ftp://localhost/v1')).toThrow(/http/)
    expect(() => normalizeAiBaseUrl('http://localhost:5273/v1?x=1')).toThrow(/query/)
    expect(() => normalizeAiBaseUrl('not a url')).toThrow(/valid URL/)
  })

  it('returns the origin of a base URL', () => {
    expect(originOf('http://127.0.0.1:5273/v1')).toBe('http://127.0.0.1:5273')
  })
})
