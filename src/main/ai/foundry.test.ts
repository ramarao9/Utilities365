import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const execFileMock = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ execFile: execFileMock }))

import {
  detectFoundry,
  foundryCandidates,
  listFoundryModels,
  parseFoundryServiceUrl,
  probeFoundry,
  startFoundry
} from './foundry'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

type Reply = string | ((args: string[]) => string)

/** Makes execFile call back with the given output (or per-command output), or ENOENT for listed paths. */
function cli(reply: Reply, missing: string[] = []) {
  execFileMock.mockImplementation((file: string, args: string[], _opts: unknown, callback: (...args: unknown[]) => void) => {
    if (missing.includes(file)) callback(Object.assign(new Error('not found'), { code: 'ENOENT' }), '', '')
    else callback(null, typeof reply === 'string' ? reply : reply(args), '')
  })
}

const ESC = String.fromCharCode(27)

// Braces matter: a function returned from beforeEach is run as a cleanup hook.
beforeEach(() => {
  execFileMock.mockReset()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('parseFoundryServiceUrl', () => {
  it('finds the service origin in CLI output', () => {
    expect(parseFoundryServiceUrl('🟢 Model management service is running on http://127.0.0.1:56952/openai/status')).toBe(
      'http://127.0.0.1:56952'
    )
    expect(parseFoundryServiceUrl('Service running at http://localhost:5273.')).toBe('http://localhost:5273')
  })

  it('reads JSON status output and ignores colour codes', () => {
    expect(parseFoundryServiceUrl('{"running":true,"urls":["http://127.0.0.1:5273"]}')).toBe('http://127.0.0.1:5273')
    expect(parseFoundryServiceUrl(`${ESC}[1mURL:${ESC}[0m http://127.0.0.1:5273${ESC}[0m`)).toBe('http://127.0.0.1:5273')
  })

  it('ignores non-loopback or port-less URLs', () => {
    expect(parseFoundryServiceUrl('see https://aka.ms/foundry-local-docs')).toBeUndefined()
    expect(parseFoundryServiceUrl('🔴 Model management service is not running!')).toBeUndefined()
  })
})

describe('foundryCandidates', () => {
  it('includes Homebrew paths on macOS and the WindowsApps alias on Windows', () => {
    expect(foundryCandidates('darwin', {})).toEqual(['foundry', '/opt/homebrew/bin/foundry', '/usr/local/bin/foundry'])
    expect(foundryCandidates('win32', { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' })[1]).toMatch(/WindowsApps.foundry\.exe$/)
  })
})

describe('probeFoundry', () => {
  it('is true when /openai/status answers like Foundry Local', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ Endpoints: ['http://127.0.0.1:5273'] })))
    expect(await probeFoundry('http://127.0.0.1:5273')).toBe(true)
  })

  it('is false for other servers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: 'not found' }, 404)))
    expect(await probeFoundry('http://127.0.0.1:11434')).toBe(false)
  })
})

describe('listFoundryModels', () => {
  it('merges cached and loaded models, loaded first', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith('/loadedmodels')
            ? json(['Phi-4-mini-instruct-generic-cpu'])
            : json(['qwen2.5-0.5b-instruct-generic-cpu', 'Phi-4-mini-instruct-generic-cpu'])
        )
      )
    )
    expect(await listFoundryModels('http://127.0.0.1:5273', 1000)).toEqual([
      { id: 'Phi-4-mini-instruct-generic-cpu', loaded: true },
      { id: 'qwen2.5-0.5b-instruct-generic-cpu', loaded: false }
    ])
  })
})

describe('detectFoundry', () => {
  it('reports not installed when no foundry binary exists', async () => {
    execFileMock.mockImplementation((_f: string, _a: string[], _o: unknown, callback: (...args: unknown[]) => void) =>
      callback(Object.assign(new Error('missing'), { code: 'ENOENT' }), '', '')
    )
    expect(await detectFoundry()).toMatchObject({ installed: false, running: false })
  })

  it('uses "foundry server status" and falls back to other install locations', async () => {
    cli('{"running":true,"state":"running","url":"http://127.0.0.1:60001"}', ['foundry'])
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ Endpoints: ['http://127.0.0.1:60001'] })))
    expect(await detectFoundry()).toMatchObject({ installed: true, running: true, baseUrl: 'http://127.0.0.1:60001/v1' })
    expect(execFileMock.mock.calls.at(-1)?.[1]).toEqual(['server', 'status', '-o', 'json'])
  })

  it('falls back to "foundry service status" on older CLIs', async () => {
    cli((args) =>
      args[0] === 'server'
        ? "error: Unrecognized command or argument 'server'."
        : '🟢 Model management service is running on http://127.0.0.1:5273/openai/status'
    )
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ Endpoints: ['http://127.0.0.1:5273'] })))
    expect(await detectFoundry()).toMatchObject({ running: true, baseUrl: 'http://127.0.0.1:5273/v1' })
    expect(execFileMock.mock.calls.map((call) => call[1][0])).toEqual(['server', 'service'])
  })

  it('reports installed but stopped (real 0.14 output)', async () => {
    cli('{"running":false,"state":"not_running"}')
    expect(await detectFoundry()).toMatchObject({ installed: true, running: false })
  })
})

describe('startFoundry', () => {
  it('surfaces why the server failed to start', async () => {
    cli((args) =>
      args[1] === 'start'
        ? `${ESC}[38;2;220;38;38m●${ESC}[0m ${ESC}[1merror:${ESC}[0m Daemon closed the connection mid-stream for op 'daemon.startup.subscribe'.`
        : '{"running":false,"state":"not_running"}'
    )
    const result = await startFoundry()
    expect(result.running).toBe(false)
    expect(result.message).toBe(
      'Foundry Local could not start: Daemon closed the connection mid-stream for op \'daemon.startup.subscribe\'. Run "foundry server logs" for details.'
    )
  })
})
