// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CliResponseType } from '@/domain/interfaces/CliResponse'
import { TerminalOutput } from './TerminalOutput'

const guid = 'a1234567-1234-1234-abcd-123456789abc'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'u365')
  Reflect.deleteProperty(navigator, 'clipboard')
})

function renderTable() {
  return render(
    <TerminalOutput
      output={{
        type: CliResponseType.Table,
        success: true,
        message: '',
        response: { data: [{ id: guid, name: 'not-a-guid' }] }
      }}
    />
  )
}

describe('table GUID copying', () => {
  it('copies only GUID cells on user action through the desktop bridge', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window, 'u365', { configurable: true, value: { clipboard: { writeText } } })
    renderTable()
    expect(writeText).not.toHaveBeenCalled()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: `Copy id: ${guid}` }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied to clipboard.'))
    expect(writeText).toHaveBeenCalledWith(guid)
  })

  it('reports browser clipboard permission failures', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    renderTable()
    fireEvent.click(screen.getByRole('button', { name: `Copy id: ${guid}` }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Permission denied'))
    expect(writeText).toHaveBeenCalledWith(guid)
  })

  it('uses the browser clipboard when the desktop bridge is absent', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    renderTable()
    fireEvent.click(screen.getByRole('button', { name: `Copy id: ${guid}` }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied to clipboard.'))
    expect(writeText).toHaveBeenCalledWith(guid)
  })

  it('reports an unavailable clipboard', async () => {
    renderTable()
    fireEvent.click(screen.getByRole('button', { name: `Copy id: ${guid}` }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Clipboard access is unavailable'))
  })
})

describe('table footer', () => {
  it('shows row and selection counts', () => {
    render(
      <TerminalOutput
        output={{ type: CliResponseType.Table, success: true, message: '', response: { data: [{ a: 1 }, { a: 2 }] } }}
        selection={{ selected: new Set([1]), selectable: () => true, toggleRow: () => {}, toggleAll: () => {} }}
      />
    )
    expect(screen.getByText('Rows: 2 · Selected: 1')).toBeTruthy()
    expect(screen.queryByText(/Displayed records/)).toBeNull()
  })
})
