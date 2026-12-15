// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FetchPage } from './FetchPage'

const mocks = vi.hoisted(() => ({
  fetchPreview: vi.fn(),
  countFetchRows: vi.fn(),
  exportFetchRows: vi.fn(),
  downloadFetchRows: vi.fn(),
  retrieveAttributes: vi.fn(),
  retrieveEntity: vi.fn()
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

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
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
    fireEvent.click(screen.getByText('Guided XML additions'))
    fireEvent.click(screen.getByRole('button', { name: 'Load metadata' }))
    await screen.findByText('Metadata loaded for account.')
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }))
    expect((screen.getByLabelText('FetchXML') as HTMLTextAreaElement).value).toContain('name="accountnumber"')
    expect((screen.getByLabelText('FetchXML') as HTMLTextAreaElement).value).toContain('name="name"')
  })
})
