// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FetchPage } from './FetchPage'

const mocks = vi.hoisted(() => ({
  fetchPreview: vi.fn(),
  countFetchRows: vi.fn(),
  exportFetchRows: vi.fn(),
  downloadFetchRows: vi.fn(),
  retrieveAttributes: vi.fn(),
  retrieveEntity: vi.fn(),
  resolveStateTransitions: vi.fn(),
  executeStateTransition: vi.fn()
}))
vi.mock('@/lib/fetchPreview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/fetchPreview')>()
  return { ...actual, fetchPreview: mocks.fetchPreview }
})
vi.mock('@/lib/fetchAll', () => ({
  countFetchRows: mocks.countFetchRows,
  exportFetchRows: mocks.exportFetchRows,
  downloadFetchRows: mocks.downloadFetchRows
}))
vi.mock('@/lib/dataverse', () => ({
  retrieveAttributes: mocks.retrieveAttributes,
  retrieveEntity: mocks.retrieveEntity,
  executeFetchXml: vi.fn()
}))
vi.mock('./stateTransitions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./stateTransitions')>()
  return {
    ...actual,
    resolveStateTransitions: mocks.resolveStateTransitions,
    executeStateTransition: mocks.executeStateTransition
  }
})

beforeEach(() => {
  mocks.resolveStateTransitions.mockResolvedValue({ supported: false, reason: 'Unsupported state model.' })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.restoreAllMocks()
})

describe('FetchXML tool', () => {
  it('previews rows and switches to JSON without calling a full export', async () => {
    mocks.fetchPreview.mockResolvedValue({ data: [{ name: 'Example' }], uniqueidattribute: 'accountid' })
    render(<FetchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Run preview' }))
    await screen.findByText(/Preview: 1 rows/)
    expect(screen.getByText('Example')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }))
    expect(screen.getByText(/"name": "Example"/)).toBeTruthy()
    expect(mocks.exportFetchRows).not.toHaveBeenCalled()
  })

  it('only downloads after a full successful export and reports failures', async () => {
    mocks.exportFetchRows.mockRejectedValue(new Error('page failed'))
    render(<FetchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    expect((await screen.findByRole('alert')).textContent).toBe('page failed')
    expect(mocks.downloadFetchRows).not.toHaveBeenCalled()
    mocks.exportFetchRows.mockResolvedValue([{ name: 'A' }])
    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }))
    await waitFor(() => expect(mocks.downloadFetchRows).toHaveBeenCalledWith([{ name: 'A' }], 'json'))
  })

  it('uses metadata to add a column while keeping the editable query', async () => {
    mocks.retrieveAttributes.mockResolvedValue({ value: [{ LogicalName: 'accountnumber', IsValidForRead: true }] })
    mocks.retrieveEntity.mockResolvedValue({ ManyToOneRelationships: [], OneToManyRelationships: [] })
    render(<FetchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Load metadata' }))
    await screen.findByText('Metadata loaded for account.')
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }))
    expect((screen.getByLabelText('FetchXML') as HTMLTextAreaElement).value).toContain('name="accountnumber"')
    expect((screen.getByLabelText('FetchXML') as HTMLTextAreaElement).value).toContain('name="name"')
    expect((screen.getByLabelText('FetchXML') as HTMLTextAreaElement).value).toContain('\n')
  })

  it('formats before execution and supports preview-only selection across JSON and table views', async () => {
    const id = '00000000-0000-0000-0000-000000000001'
    const rows = Array.from({ length: 100 }, (_, i) => ({ accountid: id, name: `Row ${i}` }))
    rows.push({ accountid: '', name: 'No ID' })
    mocks.fetchPreview.mockResolvedValue({ data: rows, uniqueidattribute: 'accountid' })
    render(<FetchPage />)
    fireEvent.change(screen.getByLabelText('FetchXML'), { target: { value: '<fetch><entity name="account"/></fetch>' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run preview' }))
    await screen.findByText(/Preview: 101 rows/)
    expect(mocks.fetchPreview.mock.calls[0][0]).toBe('<fetch>\n  <entity name="account"/>\n</fetch>\n')
    expect((screen.getByRole('checkbox', { name: 'Select preview row 101' }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    expect(screen.getByText('100 rows selected (1 unique records)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }))
    fireEvent.click(screen.getByRole('button', { name: 'Table' }))
    expect((screen.getByRole('checkbox', { name: 'Select preview row 1' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    expect(screen.getByText('0 rows selected (0 unique records)')).toBeTruthy()
  })

  it('shows a persistent responsive guided rail and formats without running', () => {
    render(<FetchPage />)
    expect(screen.getByRole('toolbar', { name: 'Fetch commands' }).className).toContain('sticky')
    expect(screen.getByRole('complementary', { name: 'Guided XML additions' }).parentElement?.className).toContain('lg:grid-cols')
    fireEvent.change(screen.getByLabelText('FetchXML'), { target: { value: '<fetch><entity name="account"/></fetch>' } })
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    expect((screen.getByLabelText('FetchXML') as HTMLTextAreaElement).value).toContain('\n  <entity')
    expect(mocks.fetchPreview).not.toHaveBeenCalled()
  })

  it('formats the query before full count and export', async () => {
    mocks.countFetchRows.mockResolvedValue(0)
    mocks.exportFetchRows.mockResolvedValue([])
    render(<FetchPage />)
    const raw = '<fetch><entity name="account"/></fetch>'
    const formatted = '<fetch>\n  <entity name="account"/>\n</fetch>\n'
    fireEvent.change(screen.getByLabelText('FetchXML'), { target: { value: raw } })
    fireEvent.click(screen.getByRole('button', { name: 'Count all' }))
    await screen.findByText(/Complete result-row count: 0/)
    expect(mocks.countFetchRows).toHaveBeenCalledWith(formatted, expect.any(Object))
    fireEvent.change(screen.getByLabelText('FetchXML'), { target: { value: raw } })
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(mocks.exportFetchRows).toHaveBeenCalledWith(formatted, expect.any(Object)))
  })

  it('confirms distinct base IDs and reports partial state changes', async () => {
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    const second = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
    mocks.fetchPreview.mockResolvedValue({
      data: [
        { accountid: id, name: 'A' },
        { accountid: id.toUpperCase(), name: 'B' },
        { accountid: second, name: 'C' }
      ],
      uniqueidattribute: 'accountid'
    })
    const capability = {
      supported: true,
      logicalName: 'account',
      entitySetName: 'accounts',
      primaryIdAttribute: 'accountid',
      targets: { activate: { statecode: 7, statuscode: 42 }, deactivate: { statecode: 3, statuscode: 99 } }
    }
    mocks.resolveStateTransitions.mockResolvedValue(capability)
    mocks.executeStateTransition.mockResolvedValue({
      succeeded: [id],
      failed: [{ id: second, reason: '403 Forbidden' }],
      notAttempted: [],
      invalid: [],
      cancelled: false
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<FetchPage />)
    fireEvent.change(screen.getByLabelText('FetchXML'), {
      target: { value: '<fetch><entity name="account"><attribute name="accountid"/></entity></fetch>' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Run preview' }))
    await screen.findByText(/Preview: 3 rows/)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Run preview' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    expect(screen.getByText('3 rows selected (2 unique records)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate selected' }))
    expect(confirm).toHaveBeenLastCalledWith('Deactivate 2 selected account record(s)?')
    expect(mocks.executeStateTransition).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate selected' }))
    await screen.findByText(`Failed: ${second} — 403 Forbidden`)
    expect(mocks.executeStateTransition).toHaveBeenCalledWith(capability, 'deactivate', [id, second], expect.any(Object))
    expect(screen.getByText(/1 succeeded, 1 failed, 0 not attempted/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Deactivate selected' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('disables state actions when the base ID is not projected', async () => {
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    mocks.fetchPreview.mockResolvedValue({ data: [{ accountid: id, name: 'A' }], uniqueidattribute: 'accountid' })
    mocks.resolveStateTransitions.mockResolvedValue({
      supported: true,
      logicalName: 'account',
      entitySetName: 'accounts',
      primaryIdAttribute: 'accountid',
      targets: { activate: { statecode: 7, statuscode: 42 }, deactivate: { statecode: 3, statuscode: 99 } }
    })
    render(<FetchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Run preview' }))
    await screen.findByText(/Preview: 1 rows/)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Run preview' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    expect((screen.getByRole('button', { name: 'Activate selected' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/Include the unaliased base primary ID/)).toBeTruthy()
  })
})
