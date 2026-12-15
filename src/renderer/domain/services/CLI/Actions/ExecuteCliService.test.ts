import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCliData } from '@/domain/services/CliParsingService'
import { CliResponseType } from '@/domain/interfaces/CliResponse'
import { handleCrmExecuteActions } from './ExecuteCliService'

const mocks = vi.hoisted(() => ({
  fetchPreview: vi.fn(),
  countFetchRows: vi.fn(),
  exportFetchRows: vi.fn(),
  downloadFetchRows: vi.fn()
}))
vi.mock('@/lib/fetchPreview', () => ({ fetchPreview: mocks.fetchPreview }))
vi.mock('@/lib/fetchAll', () => ({
  countFetchRows: mocks.countFetchRows,
  exportFetchRows: mocks.exportFetchRows,
  downloadFetchRows: mocks.downloadFetchRows
}))

beforeEach(() => vi.resetAllMocks())

describe('FetchXML CLI', () => {
  it('prompts before preview and retains the XML through the existing multi-step flow', async () => {
    const data = getCliData('execute fetchxml --output json')!
    expect((await handleCrmExecuteActions(data)).type).toBe(CliResponseType.RequestAdditionalMultiLineUserInput)
    data.steps = [{ text: '<fetch />' }]
    mocks.fetchPreview.mockResolvedValue({ data: [{ id: '1' }] })
    expect((await handleCrmExecuteActions(data)).type).toBe(CliResponseType.Table)
    expect(mocks.fetchPreview).toHaveBeenCalledWith('<fetch />', undefined)
  })

  it('runs explicit count and export without returning all rows in the response', async () => {
    const count = getCliData('execute fetchxml --count')!
    count.steps = [{ text: '<fetch />' }]
    mocks.countFetchRows.mockResolvedValue(5001)
    expect((await handleCrmExecuteActions(count)).message).toContain('5001')
    const output = getCliData('execute fetchxml --export csv')!
    output.steps = [{ text: '<fetch />' }]
    const rows = [{ value: 'x' }]
    mocks.exportFetchRows.mockResolvedValue(rows)
    const result = await handleCrmExecuteActions(output)
    expect(mocks.downloadFetchRows).toHaveBeenCalledWith(rows, 'csv')
    expect(result.response).toBeUndefined()
    expect(result.message).toContain('Prepared 1')
  })

  it('rejects invalid export options', async () => {
    const result = await handleCrmExecuteActions(getCliData('execute fetchxml --export xml')!)
    expect(result.type).toBe(CliResponseType.Error)
    expect(result.message).toContain('--export json or --export csv')
  })
})
