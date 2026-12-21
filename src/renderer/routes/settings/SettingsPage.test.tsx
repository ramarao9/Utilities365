// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiSettings } from '@shared/ipc'

vi.mock('@/lib/platform', () => ({ isDesktop: true, isWebResource: false }))

import { useAiSettings } from '@/store/aiSettings'
import { SettingsPage } from './SettingsPage'

const saved: AiSettings = {
  enabled: false,
  baseUrl: 'http://127.0.0.1:5273/v1',
  model: '',
  requestTimeoutSec: 180,
  hasApiKey: false,
  isFoundry: false
}

const ai = {
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  test: vi.fn(),
  detectFoundry: vi.fn(),
  startFoundry: vi.fn(),
  loadModel: vi.fn()
}

beforeEach(() => {
  useAiSettings.setState({ settings: null, loading: false, error: '' })
  ai.getSettings.mockResolvedValue(saved)
  ai.saveSettings.mockImplementation(async (input) => ({ ...saved, ...input, baseUrl: input.baseUrl, hasApiKey: !!input.apiKey }))
  Object.defineProperty(window, 'u365', { configurable: true, value: { ai } })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const endpoint = () => screen.getByLabelText('Endpoint') as HTMLInputElement

describe('SettingsPage', () => {
  it('detects Foundry Local, lists its models and saves the choice', async () => {
    ai.detectFoundry.mockResolvedValue({ installed: true, running: true, baseUrl: 'http://127.0.0.1:60123/v1', message: '' })
    ai.test.mockResolvedValue({
      provider: 'foundry-local',
      baseUrl: 'http://127.0.0.1:60123/v1',
      latencyMs: 12,
      models: [
        { id: 'Phi-4-mini-instruct-generic-cpu', loaded: true },
        { id: 'qwen2.5-coder-1.5b-instruct-generic-cpu', loaded: false }
      ]
    })
    render(<SettingsPage />)
    await screen.findByLabelText('Endpoint')

    fireEvent.click(screen.getByRole('button', { name: 'Detect Foundry Local' }))
    expect(await screen.findByText(/Connected to Foundry Local in 12 ms/)).toBeTruthy()
    expect(endpoint().value).toBe('http://127.0.0.1:60123/v1')
    const model = screen.getByLabelText('Model') as HTMLSelectElement
    expect(model.value).toBe('Phi-4-mini-instruct-generic-cpu')
    expect(screen.getByRole('option', { name: 'Phi-4-mini-instruct-generic-cpu (loaded)' })).toBeTruthy()

    fireEvent.click(screen.getByLabelText(/Use Local AI in Query Studio/))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText(/Saved\. Query Studio can now/)
    expect(ai.saveSettings).toHaveBeenCalledWith({
      enabled: true,
      baseUrl: 'http://127.0.0.1:60123/v1',
      model: 'Phi-4-mini-instruct-generic-cpu',
      requestTimeoutSec: 180
    })
  })

  it('offers to load a Foundry model that is not in memory', async () => {
    ai.test.mockResolvedValue({
      provider: 'foundry-local',
      baseUrl: saved.baseUrl,
      latencyMs: 5,
      models: [{ id: 'qwen2.5-coder-1.5b-instruct-generic-cpu', loaded: false }]
    })
    ai.loadModel.mockResolvedValue(undefined)
    render(<SettingsPage />)
    await screen.findByLabelText('Endpoint')
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Load model' }))
    await waitFor(() => expect(ai.loadModel).toHaveBeenCalledWith('qwen2.5-coder-1.5b-instruct-generic-cpu'))
    expect(ai.saveSettings).toHaveBeenCalled()
  })

  it('offers to start Foundry Local when it is installed but stopped', async () => {
    ai.detectFoundry.mockResolvedValue({
      installed: true,
      running: false,
      message: 'Foundry Local is installed but its service is not running.'
    })
    ai.startFoundry.mockResolvedValue({ installed: true, running: false, message: 'still stopped' })
    render(<SettingsPage />)
    await screen.findByLabelText('Endpoint')
    fireEvent.click(screen.getByRole('button', { name: 'Detect Foundry Local' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start Foundry Local' }))
    await waitFor(() => expect(ai.startFoundry).toHaveBeenCalled())
  })

  it('shows endpoint errors and validates the timeout', async () => {
    ai.test.mockRejectedValue(new Error('Only endpoints on this computer (localhost, 127.0.0.1 or [::1]) are allowed.'))
    render(<SettingsPage />)
    await screen.findByLabelText('Endpoint')
    fireEvent.change(endpoint(), { target: { value: 'http://10.0.0.5:5273/v1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Only endpoints on this computer/)

    fireEvent.change(screen.getByLabelText('Request timeout (seconds)'), { target: { value: '5' } })
    expect(screen.getByText('Enter a whole number from 10 to 1800.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
