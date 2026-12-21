import { execFile } from 'node:child_process'
import { join } from 'node:path'
import type { AiDetectResult, AiModelInfo } from '@shared/ipc'
import { AppError } from '../errors'
import { requestJson, requestText } from './client'
import { isLoopbackHost } from './endpoint'

const PROBE_TIMEOUT_MS = 3_000
const CLI_TIMEOUT_MS = 15_000
const START_TIMEOUT_MS = 90_000
const LOAD_TIMEOUT_MS = 10 * 60_000

/** True when the server at `origin` is Foundry Local (it answers GET /openai/status). */
export async function probeFoundry(origin: string): Promise<boolean> {
  try {
    const status = await requestJson<{ Endpoints?: unknown; ModelDirPath?: unknown }>(`${origin}/openai/status`, {
      timeoutMs: PROBE_TIMEOUT_MS
    })
    return Array.isArray(status.Endpoints) || typeof status.ModelDirPath === 'string'
  } catch {
    return false
  }
}

const stringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.length > 0) : []

/** Cached Foundry Local models, each marked loaded or not. Loaded models come first. */
export async function listFoundryModels(origin: string, timeoutMs: number): Promise<AiModelInfo[]> {
  const [cached, loaded] = await Promise.all([
    // Newer daemons may only expose the OpenAI-style list; fall back to it.
    requestJson<unknown>(`${origin}/openai/models`, { timeoutMs }).catch(async () => {
      const list = await requestJson<{ data?: { id?: unknown }[] }>(`${origin}/v1/models`, { timeoutMs })
      return (list.data ?? []).map((item) => item.id)
    }),
    requestJson<unknown>(`${origin}/openai/loadedmodels`, { timeoutMs }).catch(() => [])
  ])
  const loadedSet = new Set(stringArray(loaded).map((id) => id.toLowerCase()))
  const ids = [...new Set([...stringArray(loaded), ...stringArray(cached)])]
  return ids
    .map((id) => ({ id, loaded: loadedSet.has(id.toLowerCase()) }))
    .sort((a, b) => Number(b.loaded) - Number(a.loaded) || a.id.localeCompare(b.id))
}

export async function isFoundryModelLoaded(origin: string, model: string): Promise<boolean> {
  const loaded = await requestJson<unknown>(`${origin}/openai/loadedmodels`, { timeoutMs: PROBE_TIMEOUT_MS })
  return stringArray(loaded).some((id) => id.toLowerCase() === model.toLowerCase())
}

/** Loads a cached model into memory, keeping it there for an hour of idle time. */
export async function loadFoundryModel(origin: string, model: string, signal?: AbortSignal): Promise<void> {
  await requestText(`${origin}/openai/load/${encodeURIComponent(model)}?ttl=3600`, { timeoutMs: LOAD_TIMEOUT_MS, signal })
}

/** Where the foundry CLI may live; GUI apps on macOS don't inherit the shell's PATH. */
export function foundryCandidates(platform = process.platform, env = process.env): string[] {
  const list = ['foundry']
  if (platform === 'win32') {
    if (env['LOCALAPPDATA']) list.push(join(env['LOCALAPPDATA'], 'Microsoft', 'WindowsApps', 'foundry.exe'))
  } else {
    list.push('/opt/homebrew/bin/foundry', '/usr/local/bin/foundry')
  }
  return list
}

interface CliOutput {
  stdout: string
  stderr: string
}

function run(file: string, args: string[], timeoutMs: number): Promise<CliOutput> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      // NO_COLOR keeps ANSI escape codes out of the output we parse.
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024, env: { ...process.env, NO_COLOR: '1' } },
      (error, stdout, stderr) => {
        // A non-zero exit still produces useful output (e.g. "server is not running").
        if (error && (error as NodeJS.ErrnoException).code === 'ENOENT') return reject(error)
        if (error && !stdout && !stderr) return reject(error)
        resolve({ stdout: String(stdout), stderr: String(stderr) })
      }
    )
  })
}

/** Removes ANSI colour codes, which some CLI versions print even when NO_COLOR is set. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g')
const stripAnsi = (text: string) => text.replace(ANSI, '')

/** Runs the foundry CLI from the first location that exists, or returns null when it isn't installed. */
async function runFoundry(args: string[], timeoutMs: number): Promise<string | null> {
  for (const candidate of foundryCandidates()) {
    try {
      const output = await run(candidate, args, timeoutMs)
      return stripAnsi(`${output.stdout}\n${output.stderr}`)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw new AppError('foundry_cli_failed', `The foundry command failed: ${(err as Error).message.split(/\r?\n/)[0]}`)
    }
  }
  return null
}

const isUnknownCommand = (output: string) => /unrecognized command|unknown command/i.test(output)

/**
 * Runs a server command. Foundry Local 0.14+ calls it `foundry server …`; earlier
 * versions used `foundry service …`, so fall back when the first is not recognized.
 */
async function runServerCommand(command: 'status' | 'start', timeoutMs: number): Promise<string | null> {
  const modern = await runFoundry(command === 'status' ? ['server', 'status', '-o', 'json'] : ['server', 'start'], timeoutMs)
  if (modern === null || !isUnknownCommand(modern)) return modern
  return (await runFoundry(['service', command], timeoutMs)) ?? modern
}

/** Finds the first loopback http(s) URL in CLI output and returns its origin. */
export function parseFoundryServiceUrl(output: string): string | undefined {
  for (const match of stripAnsi(output).matchAll(/https?:\/\/[^\s'"<>)\],]+/g)) {
    try {
      const url = new URL(match[0].replace(/[.,;:!]+$/, ''))
      if (isLoopbackHost(url.hostname) && url.port) return url.origin
    } catch {
      /* keep looking */
    }
  }
  return undefined
}

/** True when something OpenAI-compatible (Foundry Local or not) answers at the origin. */
async function answers(origin: string): Promise<boolean> {
  if (await probeFoundry(origin)) return true
  try {
    await requestJson(`${origin}/v1/models`, { timeoutMs: PROBE_TIMEOUT_MS })
    return true
  } catch {
    return false
  }
}

const NOT_INSTALLED: AiDetectResult = {
  installed: false,
  running: false,
  message:
    'Foundry Local is not installed (the foundry command was not found). Install it with "winget install Microsoft.FoundryLocal" on Windows or "brew install microsoft/foundrylocal/foundrylocal" on macOS.'
}

/** Asks the foundry CLI where the server is listening and confirms it answers. */
export async function detectFoundry(): Promise<AiDetectResult> {
  const output = await runServerCommand('status', CLI_TIMEOUT_MS)
  if (output === null) return NOT_INSTALLED
  const origin = parseFoundryServiceUrl(output)
  if (origin && (await answers(origin))) {
    return { installed: true, running: true, baseUrl: `${origin}/v1`, message: `Foundry Local is running at ${origin}.` }
  }
  return {
    installed: true,
    running: false,
    message: 'Foundry Local is installed but its server is not running. Start it here or run "foundry server start".'
  }
}

/** Starts the Foundry Local server (user-initiated), then detects it. */
export async function startFoundry(): Promise<AiDetectResult> {
  const output = await runServerCommand('start', START_TIMEOUT_MS)
  if (output === null) return NOT_INSTALLED
  const result = await detectFoundry()
  if (result.running) return result
  const problem = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /error/i.test(line))
  return {
    ...result,
    message: problem
      ? `Foundry Local could not start: ${problem.replace(/^[^A-Za-z]*error:\s*/i, '')} Run "foundry server logs" for details.`
      : result.message
  }
}
