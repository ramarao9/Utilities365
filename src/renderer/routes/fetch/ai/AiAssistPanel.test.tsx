// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiSettings } from '@shared/ipc'

const mocks = vi.hoisted(() => ({ generateFetchXml: vi.fn(), explainFetchXml: vi.fn(), getSettings: vi.fn() }))
vi.mock('@/lib/platform', () => ({ isDesktop: true, isWebResource: false }))
vi.mock('./assistant', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./assistant')>()),
  generateFetchXml: mocks.generateFetchXml,
  explainFetchXml: mocks.explainFetchXml
}))

import { useAiSettings } from '@/store/aiSettings'
import { AiAssistPanel } from './AiAssistPanel'

const ready: AiSettings = {
  enabled: true,
  baseUrl: 'http://127.0.0.1:5273/v1',
  model: 'Phi-4-mini-instruct-generic-cpu',
  requestTimeoutSec: 180,
  hasApiKey: false,
  isFoundry: true
}

const onApply = vi.fn()
const renderPanel = () =>
  render(
    <MemoryRouter>
      <AiAssistPanel table="account" tableLabel="Account" xml="<fetch />" labels={{}} disabled={false} onApply={onApply} />
    </MemoryRouter>
  )

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(window, 'u365', {
    configurable: true,
    value: { ai: { getSettings: mocks.getSettings }, clipboard: { writeText: vi.fn() } }
  })
  useAiSettings.setState({ settings: ready, loading: false, error: '' })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('AiAssistPanel', () => {
  it('offers setup when Local AI is not configured', () => {
    useAiSettings.setState({ settings: { ...ready, enabled: false } })
    renderPanel()
    expect(screen.getByRole('link', { name: 'Set up Local AI' }).getAttribute('href')).toBe('/settings')
    expect(screen.queryByRole('button', { name: 'Generate' })).toBeNull()
  })

  it('generates, shows the result for review and applies it on request', async () => {
    mocks.generateFetchXml.mockResolvedValue({
      xml: '<fetch top="5"><entity name="account" /></fetch>',
      warnings: ['Unknown column "bogus" on account. Use only columns from the list.'],
      attempts: 2,
      elapsedMs: 4200
    })
    renderPanel()
    expect((screen.getByRole('button', { name: 'Generate' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Describe the query'), { target: { value: 'top 5 accounts' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    expect((await screen.findByLabelText('Generated FetchXML')).textContent).toContain('top="5"')
    expect(mocks.generateFetchXml).toHaveBeenCalledWith(
      'account',
      'top 5 accounts',
      expect.objectContaining({ model: ready.model })
    )
    expect(screen.getByText(/bogus/)).toBeTruthy()
    expect(screen.getByText(/corrected once/)).toBeTruthy()
    expect(onApply).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Apply to query' }))
    expect(onApply).toHaveBeenCalledWith('<fetch top="5"><entity name="account" /></fetch>')
    expect(screen.queryByLabelText('Generated FetchXML')).toBeNull()
  })

  it('shows errors with a link to settings', async () => {
    mocks.generateFetchXml.mockRejectedValue(new Error("Can't reach the local AI endpoint at http://127.0.0.1:5273."))
    renderPanel()
    fireEvent.change(screen.getByLabelText('Describe the query'), { target: { value: 'x' } })
    fireEvent.keyDown(screen.getByLabelText('Describe the query'), { key: 'Enter', ctrlKey: true })
    expect((await screen.findByRole('alert')).textContent).toMatch(/Can't reach/)
    expect(screen.getByRole('link', { name: 'Open Settings' })).toBeTruthy()
  })

  it('explains the current query and reports a Foundry port change', async () => {
    mocks.explainFetchXml.mockResolvedValue({
      text: 'Returns every account.',
      attempts: 1,
      elapsedMs: 900,
      baseUrlChanged: 'http://127.0.0.1:61000/v1'
    })
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Explain query' }))
    expect(await screen.findByText('Returns every account.')).toBeTruthy()
    expect(mocks.explainFetchXml).toHaveBeenCalledWith('<fetch />', {}, expect.anything())
    expect(screen.getByText(/moved to 127.0.0.1:61000/)).toBeTruthy()
    expect(useAiSettings.getState().settings?.baseUrl).toBe('http://127.0.0.1:61000/v1')
  })

  it('cancels a running request', async () => {
    mocks.generateFetchXml.mockImplementation(
      (_t: string, _r: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })))
        )
    )
    renderPanel()
    fireEvent.change(screen.getByLabelText('Describe the query'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Cancelled.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('collapses and remembers it', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /Local AI/ }))
    expect(screen.queryByLabelText('Describe the query')).toBeNull()
    expect(localStorage.getItem('u365.queryStudio.aiCollapsed')).toBe('true')
  })
})
