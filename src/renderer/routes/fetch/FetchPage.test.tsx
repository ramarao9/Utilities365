// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FetchPage } from './FetchPage'

const mocks = vi.hoisted(() => ({
  fetchPreview: vi.fn(),
  countFetchRows: vi.fn(),
  exportFetchRows: vi.fn(),
  downloadFetchRows: vi.fn(),
  retrieveAttributes: vi.fn(),
  retrieveEntitites: vi.fn(),
  retrieveEntity: vi.fn(),
  retrieveMultiple: vi.fn(),
  resolveStateTransitions: vi.fn(),
  executeStateTransition: vi.fn(),
  fetchAttributeLabels: vi.fn()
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
  retrieveEntitites: mocks.retrieveEntitites,
  retrieveEntity: mocks.retrieveEntity,
  retrieveMultiple: mocks.retrieveMultiple,
  executeFetchXml: vi.fn()
}))
vi.mock('./friendlyNames', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./friendlyNames')>()
  return { ...actual, fetchAttributeLabels: mocks.fetchAttributeLabels }
})
vi.mock('./stateTransitions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./stateTransitions')>()
  return {
    ...actual,
    resolveStateTransitions: mocks.resolveStateTransitions,
    executeStateTransition: mocks.executeStateTransition
  }
})

beforeEach(() => {
  localStorage.clear()
  mocks.fetchAttributeLabels.mockResolvedValue({ labels: {}, unavailable: false })
  mocks.resolveStateTransitions.mockResolvedValue({ supported: false, reason: 'Unsupported state model.' })
  mocks.retrieveAttributes.mockResolvedValue({ value: [] })
  mocks.retrieveEntitites.mockResolvedValue({ value: [] })
  mocks.retrieveEntity.mockResolvedValue({ ManyToOneRelationships: [], OneToManyRelationships: [] })
  mocks.retrieveMultiple.mockResolvedValue({ value: [] })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.restoreAllMocks()
})

const builder = () => within(screen.getByRole('complementary', { name: 'Query builder' }))
const openTab = (name: string) => fireEvent.click(builder().getByRole('tab', { name }))
const openMain = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
const xmlInput = () => screen.getByRole('textbox', { name: 'FetchXML' })
const xmlValue = () => (xmlInput() as HTMLTextAreaElement).value
/** The column picker's checkbox for a logical name (columns already in the query read "… In query"). */
const columnBox = (name: string) =>
  builder().queryByRole('checkbox', {
    name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}\\s*(In query)?$`)
  }) as HTMLInputElement | null

describe('Query Studio', () => {
  it('previews rows and switches to JSON without calling a full export', async () => {
    mocks.fetchPreview.mockResolvedValue({ data: [{ name: 'Example' }], uniqueidattribute: 'accountid' })
    render(<FetchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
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
    await waitFor(() => expect(columnBox('accountnumber')?.disabled).toBe(false))
    expect((screen.getByRole('button', { name: 'Add column' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(columnBox('accountnumber')!)
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }))
    expect((xmlInput() as HTMLTextAreaElement).value).toContain('name="accountnumber"')
    expect((xmlInput() as HTMLTextAreaElement).value).toContain('name="name"')
    expect((xmlInput() as HTMLTextAreaElement).value).toContain('\n')
  })

  it('searches columns and adds several at once, marking ones already in the query', async () => {
    mocks.retrieveAttributes.mockResolvedValue({
      value: ['accountnumber', 'emailaddress1', 'name', 'telephone1'].map((LogicalName) => ({
        LogicalName,
        IsValidForRead: true
      }))
    })
    render(<FetchPage />)
    await waitFor(() => expect(columnBox('telephone1')?.disabled).toBe(false))
    expect(columnBox('name')?.checked).toBe(true)
    expect(columnBox('name')?.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Search columns'), { target: { value: 'tele' } })
    expect(columnBox('accountnumber')).toBeNull()
    fireEvent.click(columnBox('telephone1')!)
    fireEvent.change(screen.getByLabelText('Search columns'), { target: { value: '' } })
    fireEvent.click(columnBox('emailaddress1')!)
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 columns' }))
    const names = Array.from(
      new DOMParser().parseFromString(xmlValue(), 'application/xml').querySelectorAll('entity > attribute')
    ).map((element) => element.getAttribute('name'))
    expect(names).toEqual(['emailaddress1', 'telephone1', 'name'])
    expect(columnBox('telephone1')?.disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Add column' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('hides the record ID column until asked and follows the app theme', async () => {
    const id = '00000000-0000-0000-0000-000000000001'
    mocks.fetchPreview.mockResolvedValue({ data: [{ accountid: id, name: 'Example' }], uniqueidattribute: 'accountid' })
    render(<FetchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await screen.findByText('Example')
    expect(screen.queryByRole('columnheader', { name: 'accountid' })).toBeNull()
    expect(screen.getByRole('table').closest('div')?.className).not.toContain('slate-950')
    expect(screen.getByRole('checkbox', { name: 'Select preview row 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show IDs' }))
    expect(screen.getByRole('columnheader', { name: 'accountid' })).toBeTruthy()
    expect(localStorage.getItem('u365.queryStudio.showRecordId')).toBe('true')
  })

  it('hides lookup ID columns by default and keeps queried columns that have no values', async () => {
    const id = '00000000-0000-0000-0000-000000000001'
    mocks.fetchPreview.mockResolvedValue({
      data: [{ accountid: id, name: 'Example', _primarycontactid_value: id }],
      uniqueidattribute: 'accountid'
    })
    render(<FetchPage />)
    fireEvent.change(xmlInput(), {
      target: {
        value:
          '<fetch><entity name="account"><attribute name="name"/><attribute name="primarycontactid"/><link-entity name="contact" alias="pc" from="contactid" to="primarycontactid" link-type="outer"><attribute name="birthdate"/></link-entity></entity></fetch>'
      }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await screen.findByText('Example')
    expect(screen.queryByRole('columnheader', { name: '_primarycontactid_value' })).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'pc.birthdate' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show IDs' }))
    expect(screen.getByRole('columnheader', { name: '_primarycontactid_value' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'accountid' })).toBeTruthy()
  })

  it('formats before execution and supports preview-only selection across JSON and table views', async () => {
    const id = '00000000-0000-0000-0000-000000000001'
    const rows = Array.from({ length: 100 }, (_, i) => ({ accountid: id, name: `Row ${i}` }))
    rows.push({ accountid: '', name: 'No ID' })
    mocks.fetchPreview.mockResolvedValue({ data: rows, uniqueidattribute: 'accountid' })
    render(<FetchPage />)
    fireEvent.change(xmlInput(), { target: { value: '<fetch><entity name="account"/></fetch>' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await screen.findByText(/Preview: 101 rows/)
    expect(mocks.fetchPreview.mock.calls[0][0]).toBe('<fetch>\n  <entity name="account"/>\n</fetch>\n')
    expect((screen.getByRole('checkbox', { name: 'Select preview row 101' }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    expect(screen.getByRole('button', { name: 'Activate 1 selected record' })).toBeTruthy()
    expect(screen.queryByText(/rows selected/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }))
    fireEvent.click(screen.getByRole('button', { name: 'Table' }))
    expect((screen.getByRole('checkbox', { name: 'Select preview row 1' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    expect(screen.getByRole('button', { name: 'Activate 0 selected records' })).toBeTruthy()
  })

  it('shows a persistent responsive guided rail and formats without running', () => {
    render(<FetchPage />)
    expect(screen.getByRole('toolbar', { name: 'Fetch commands' }).className).toContain('sticky')
    expect(screen.getByRole('complementary', { name: 'Query builder' }).parentElement?.parentElement?.className).toContain(
      'lg:grid-cols'
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Query Studio' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Query builder' })).toBeTruthy()
    expect(screen.getByLabelText('Table')).toBeTruthy()
    expect(screen.getByLabelText('Apply to')).toBeTruthy()
    expect(
      builder()
        .getAllByRole('tab')
        .map((tab) => tab.textContent)
    ).toEqual(['Columns', 'Filters', 'Related tables'])
    fireEvent.change(xmlInput(), { target: { value: '<fetch><entity name="account"/></fetch>' } })
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    expect((xmlInput() as HTMLTextAreaElement).value).toContain('\n  <entity')
    expect(mocks.fetchPreview).not.toHaveBeenCalled()
  })

  it('reloads metadata for a changed base table, resets stale controls, and preserves raw XML', async () => {
    mocks.retrieveAttributes.mockImplementation(async (key: string) => ({
      value: [{ LogicalName: key.includes('contact') ? 'fullname' : 'accountnumber', IsValidForRead: true }]
    }))
    mocks.retrieveEntity.mockImplementation(async (key: string, _select: unknown, expand: unknown) =>
      expand
        ? {
            ManyToOneRelationships: [
              {
                SchemaName: key.includes('contact') ? 'contact_rel' : 'account_rel',
                ReferencingEntity: key.includes('contact') ? 'contact' : 'account',
                ReferencedEntity: 'accountkpitem'
              }
            ],
            OneToManyRelationships: []
          }
        : { DisplayName: { UserLocalizedLabel: { Label: key.includes('contact') ? 'Contact' : 'Account' } } }
    )
    render(<FetchPage />)
    await waitFor(() => expect(columnBox('accountnumber')).toBeTruthy())
    openTab('Filters')
    fireEvent.change(screen.getByLabelText('Filter operator'), { target: { value: 'like' } })
    fireEvent.change(screen.getByLabelText('Filter value'), { target: { value: 'old filter' } })
    const updated = '<fetch><entity name="contact"><attribute name="fullname"/></entity></fetch>'
    fireEvent.change(xmlInput(), { target: { value: updated } })
    expect((xmlInput() as HTMLTextAreaElement).value).toBe(updated)
    expect((screen.getByLabelText('Filter value') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Filter operator') as HTMLSelectElement).value).toBe('eq')
    expect((screen.getByRole('button', { name: 'Add condition' }) as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => expect((screen.getByLabelText('Filter column') as HTMLSelectElement).value).toBe('fullname'))
    openTab('Columns')
    expect(columnBox('fullname')).toBeTruthy()
    expect(columnBox('accountnumber')).toBeNull()
    openTab('Related tables')
    expect(await screen.findByRole('option', { name: 'accountkpitem — via contact_rel' })).toBeTruthy()
    expect((xmlInput() as HTMLTextAreaElement).value).toBe(updated)
  })

  it('ignores a stale metadata response after the base table changes', async () => {
    let finishAccount!: (value: { value: { LogicalName: string }[] }) => void
    const pending = new Promise<{ value: { LogicalName: string }[] }>((resolve) => {
      finishAccount = resolve
    })

    mocks.retrieveAttributes.mockImplementation((key: string) =>
      key.includes('account') ? pending : Promise.resolve({ value: [{ LogicalName: 'fullname' }] })
    )
    render(<FetchPage />)
    await waitFor(() =>
      expect(mocks.retrieveAttributes).toHaveBeenCalledWith("LogicalName='account'", undefined, expect.any(Array))
    )
    fireEvent.change(xmlInput(), {
      target: { value: '<fetch><entity name="contact"><attribute name="contactid"/></entity></fetch>' }
    })
    await waitFor(() => expect(columnBox('fullname')).toBeTruthy())
    finishAccount({ value: [{ LogicalName: 'stale_column' }] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(columnBox('fullname')).toBeTruthy()
    expect(columnBox('stale_column')).toBeNull()
  })

  it('surfaces synchronous metadata failures and permits a retry', async () => {
    mocks.retrieveAttributes.mockImplementationOnce(() => {
      throw new Error('Not connected to an environment.')
    })
    render(<FetchPage />)
    expect((await screen.findByRole('alert')).textContent).toContain('Not connected to an environment.')
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Reload metadata' }) as HTMLButtonElement).disabled).toBe(false)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Reload metadata' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('shows localized base and related table names with logical names', async () => {
    mocks.retrieveEntity.mockImplementation(async (key: string, _select: unknown, expand: unknown) =>
      expand
        ? {
            ManyToOneRelationships: [
              { SchemaName: 'account_kpi', ReferencingEntity: 'account', ReferencedEntity: 'accountkpitem' }
            ],
            OneToManyRelationships: []
          }
        : { DisplayName: { UserLocalizedLabel: { Label: key.includes('accountkpitem') ? 'Account KPI Item' : 'Account' } } }
    )
    mocks.retrieveEntitites.mockResolvedValue({
      value: [{ LogicalName: 'accountkpitem', DisplayName: { UserLocalizedLabel: { Label: 'Account KPI Item' } } }]
    })
    render(<FetchPage />)
    fireEvent.change(xmlInput(), {
      target: { value: '<fetch><entity name="account"><link-entity name="accountkpitem" alias="related1"/></entity></fetch>' }
    })
    await screen.findByRole('option', { name: 'Account (account)' })
    expect(await screen.findByRole('option', { name: 'Account KPI Item (accountkpitem) — related1' })).toBeTruthy()
    openTab('Related tables')
    expect(await screen.findByRole('option', { name: 'Account KPI Item (accountkpitem) — via account_kpi' })).toBeTruthy()
  })

  it('formats the query before full count and export', async () => {
    mocks.countFetchRows.mockResolvedValue(0)
    mocks.exportFetchRows.mockResolvedValue([])
    render(<FetchPage />)
    const raw = '<fetch><entity name="account"/></fetch>'
    const formatted = '<fetch>\n  <entity name="account"/>\n</fetch>\n'
    fireEvent.change(xmlInput(), { target: { value: raw } })
    fireEvent.click(screen.getByRole('button', { name: 'Count all' }))
    await screen.findByText(/Complete result-row count: 0/)
    expect(mocks.countFetchRows).toHaveBeenCalledWith(formatted, expect.any(Object))
    fireEvent.change(xmlInput(), { target: { value: raw } })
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
    fireEvent.change(xmlInput(), {
      target: { value: '<fetch><entity name="account"><attribute name="accountid"/></entity></fetch>' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await screen.findByText(/Preview: 3 rows/)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate 2 selected records' }))
    expect(confirm).toHaveBeenLastCalledWith('Deactivate 2 selected account record(s)?')
    expect(mocks.executeStateTransition).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate 2 selected records' }))
    await screen.findByText(`Failed: ${second} — 403 Forbidden`)
    expect(mocks.executeStateTransition).toHaveBeenCalledWith(capability, 'deactivate', [id, second], expect.any(Object))
    expect(screen.getByText(/1 succeeded, 1 failed, 0 not attempted/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Deactivate 0 selected records' }) as HTMLButtonElement).disabled).toBe(true)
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
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await screen.findByText(/Preview: 1 rows/)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible preview rows' }))
    const activate = screen.getByRole('button', { name: 'Activate 1 selected record' }) as HTMLButtonElement
    expect(activate.disabled).toBe(true)
    expect(activate.parentElement?.title).toMatch(/Include the unaliased base primary ID/)
  })

  it('links primary names to the Dataverse record without an app ID', async () => {
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    const openExternal = vi.fn().mockResolvedValue(undefined)
    window.u365 = { shell: { openExternal } } as unknown as typeof window.u365
    vi.spyOn(await import('@/domain/helpers/crmutil'), 'getRecordUrl').mockImplementation(
      (name, recordId) => `https://org.example/main.aspx?etn=${name}&id=${recordId}&pagetype=entityrecord`
    )
    mocks.fetchPreview.mockResolvedValue({
      data: [{ accountid: id, name: 'Dunder Mifflin', description: 'plain' }],
      uniqueidattribute: 'accountid',
      primarynameattribute: 'name',
      logicalName: 'account'
    })
    render(<FetchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    const link = await screen.findByRole('link', { name: 'Dunder Mifflin' })
    expect(screen.queryByRole('link', { name: 'plain' })).toBeNull()
    fireEvent.click(link)
    expect(openExternal).toHaveBeenCalledWith(`https://org.example/main.aspx?etn=account&id=${id}&pagetype=entityrecord`)
  })

  it('names the removed element in a dismissible toast', () => {
    render(<FetchPage />)
    const tree = within(screen.getByRole('tree', { name: 'FetchXML structure' }))
    fireEvent.click(tree.getByRole('button', { name: 'Remove attribute name' }))
    expect(screen.getByText('Removed column "name".')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(screen.queryByText('Removed column "name".')).toBeNull()
  })
  describe('table picker', () => {
    const tables = {
      value: [
        {
          LogicalName: 'account',
          DisplayName: { UserLocalizedLabel: { Label: 'Account' } },
          PrimaryIdAttribute: 'accountid',
          PrimaryNameAttribute: 'name'
        },
        {
          LogicalName: 'contact',
          DisplayName: { UserLocalizedLabel: { Label: 'Contact' } },
          PrimaryIdAttribute: 'contactid',
          PrimaryNameAttribute: 'fullname'
        }
      ]
    }
    const tableInput = () => screen.getByLabelText('Table') as HTMLInputElement

    it('loads every table and switches without asking while the query is still the starter', async () => {
      mocks.retrieveEntitites.mockResolvedValue(tables)
      const confirm = vi.spyOn(window, 'confirm')
      render(<FetchPage />)
      await waitFor(() => expect(tableInput().value).toBe('Account (account)'))
      expect(mocks.retrieveEntitites).toHaveBeenCalledWith(
        ['LogicalName', 'DisplayName', 'PrimaryIdAttribute', 'PrimaryNameAttribute'],
        'IsValidForAdvancedFind eq true'
      )
      fireEvent.focus(tableInput())
      expect(
        within(screen.getByRole('listbox', { name: 'Tables' }))
          .getAllByRole('option')
          .map((option) => option.textContent)
      ).toEqual(['Account (account)', 'Contact (contact)'])
      fireEvent.change(tableInput(), { target: { value: 'cont' } })
      expect(
        within(screen.getByRole('listbox', { name: 'Tables' }))
          .getAllByRole('option')
          .map((option) => option.textContent)
      ).toEqual(['Contact (contact)'])
      fireEvent.click(screen.getByRole('option', { name: 'Contact (contact)' }))
      expect(confirm).not.toHaveBeenCalled()
      expect(xmlValue()).toBe(
        '<fetch>\n  <entity name="contact">\n    <attribute name="contactid" />\n    <attribute name="fullname" />\n  </entity>\n</fetch>'
      )
      expect(screen.getByText('Started a new query for Contact (contact).')).toBeTruthy()
    })

    it('asks before clearing an edited query and keeps it when cancelled', async () => {
      mocks.retrieveEntitites.mockResolvedValue(tables)
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
      render(<FetchPage />)
      await waitFor(() => expect(tableInput().value).toBe('Account (account)'))
      const edited = '<fetch><entity name="account"><attribute name="accountnumber"/></entity></fetch>'
      fireEvent.change(xmlInput(), { target: { value: edited } })
      fireEvent.focus(tableInput())
      fireEvent.click(screen.getByRole('option', { name: 'Contact (contact)' }))
      expect(confirm).toHaveBeenLastCalledWith('Switch to Contact (contact)? This clears the current FetchXML query.')
      expect(xmlValue()).toBe(edited)
      expect(tableInput().value).toBe('Account (account)')
      fireEvent.change(tableInput(), { target: { value: 'contact' } })
      fireEvent.keyDown(tableInput(), { key: 'Enter' })
      expect(confirm).toHaveBeenCalledTimes(2)
      expect(xmlValue()).toContain('<entity name="contact">')
      await waitFor(() => expect(tableInput().value).toBe('Contact (contact)'))
    })

    it('reports when the table list cannot be loaded', async () => {
      mocks.retrieveEntitites.mockRejectedValue(new Error('Forbidden'))
      render(<FetchPage />)
      expect(await screen.findByText('Table list unavailable; edit the XML to change tables.')).toBeTruthy()
      expect(tableInput().disabled).toBe(true)
    })
  })

  it('moves between builder tabs with the keyboard', () => {
    render(<FetchPage />)
    const columns = screen.getByRole('tab', { name: 'Columns' })
    expect(columns.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(columns, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Filters' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText('Filter operator')).toBeTruthy()
    expect(screen.queryByLabelText('Column')).toBeNull()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Filters' }), { key: 'ArrowLeft' })
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Columns' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Related tables' }).getAttribute('aria-selected')).toBe('true')
    expect(builder().getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(
      screen.getByRole('tab', { name: 'Related tables' }).id
    )
  })

  describe('results tab, tree, names and paging', () => {
    const page = (data: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
      data,
      uniqueidattribute: 'accountid',
      page: 1,
      pageSize: 5000,
      pageable: true,
      moreRecords: false,
      ...extra
    })
    const tree = () => within(screen.getByRole('tree', { name: 'FetchXML structure' }))

    it('shows results in their own tab with a clear Table/JSON state', async () => {
      mocks.fetchPreview.mockResolvedValue(page([{ name: 'Example' }]))
      render(<FetchPage />)
      expect(screen.getByRole('tab', { name: 'FetchXML' }).getAttribute('aria-selected')).toBe('true')
      openMain('Results')
      expect(screen.getByText('Run the query to see results.')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Run' }))
      await screen.findByText('Example')
      expect(screen.getByRole('tab', { name: 'Results' }).getAttribute('aria-selected')).toBe('true')
      expect(screen.queryByRole('textbox', { name: 'FetchXML' })).toBeNull()
      expect(screen.getByRole('tree', { name: 'FetchXML structure' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Table' }).getAttribute('aria-pressed')).toBe('true')
      fireEvent.click(screen.getByRole('button', { name: 'JSON' }))
      expect(screen.getByRole('button', { name: 'JSON' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('button', { name: 'Table' }).getAttribute('aria-pressed')).toBe('false')
      openMain('FetchXML')
      fireEvent.change(xmlInput(), {
        target: { value: '<fetch><entity name="account"><attribute name="accountid"/></entity></fetch>' }
      })
      openMain('Results')
      expect(screen.getByText(/The query has changed since these results were loaded/)).toBeTruthy()
    })

    it('keeps the tree and XML in sync in both directions', async () => {
      render(<FetchPage />)
      fireEvent.change(xmlInput(), {
        target: {
          value:
            '<fetch><entity name="account"><attribute name="name"/><filter><condition attribute="name" operator="eq" value="A"/></filter>' +
            '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="related1"><attribute name="fullname"/></link-entity></entity></fetch>'
        }
      })
      expect(tree().getByRole('treeitem', { name: 'condition name equals "A"' })).toBeTruthy()
      fireEvent.click(tree().getByRole('treeitem', { name: 'condition name equals "A"' }))
      const editor = within(screen.getByRole('form', { name: 'Edit condition' }))
      fireEvent.change(editor.getByLabelText('operator'), { target: { value: 'like' } })
      fireEvent.change(editor.getByLabelText('value'), { target: { value: '%B%' } })
      fireEvent.click(editor.getByRole('button', { name: 'Apply changes' }))
      expect(xmlValue()).toContain('operator="like" value="%B%"')
      expect(tree().getByRole('treeitem', { name: 'condition name like "%B%"' })).toBeTruthy()
      fireEvent.keyDown(tree().getByRole('treeitem', { name: 'condition name like "%B%"' }), { key: 'Delete' })
      expect(xmlValue()).not.toContain('<filter')
      fireEvent.click(tree().getByRole('treeitem', { name: 'link-entity contact (related1) · inner' }))
      expect((screen.getByLabelText('Apply to') as HTMLSelectElement).value).toBe('related1')
      vi.spyOn(window, 'confirm').mockReturnValueOnce(true)
      fireEvent.click(tree().getByRole('button', { name: 'Remove link-entity contact (related1) · inner' }))
      expect(xmlValue()).not.toContain('link-entity')
      expect((screen.getByLabelText('Apply to') as HTMLSelectElement).value).toBe('')
      expect(tree().queryByRole('button', { name: /Remove entity/ })).toBeNull()
      fireEvent.change(xmlInput(), { target: { value: '<fetch><entity name="account">' } })
      expect(screen.getByText('Fix the XML to see the structure.')).toBeTruthy()
    })

    it('switches between friendly and logical names', async () => {
      mocks.fetchAttributeLabels.mockResolvedValue({ labels: { account: { name: 'Account Name' } }, unavailable: false })
      mocks.retrieveAttributes.mockResolvedValue({
        value: [{ LogicalName: 'name', IsValidForRead: true, DisplayName: { UserLocalizedLabel: { Label: 'Account Name' } } }]
      })
      mocks.fetchPreview.mockResolvedValue(page([{ name: 'Example' }]))
      render(<FetchPage />)
      await waitFor(() => expect(columnBox('Account Name (name)')).toBeTruthy())
      await waitFor(() => expect(tree().getByRole('treeitem', { name: 'attribute Account Name' })).toBeTruthy())
      fireEvent.click(screen.getByRole('button', { name: 'Run' }))
      expect(await screen.findByRole('columnheader', { name: 'Account Name' })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Logical' }))
      expect(screen.getByRole('columnheader', { name: 'name' })).toBeTruthy()
      expect(tree().getByRole('treeitem', { name: 'attribute name' })).toBeTruthy()
      expect(columnBox('name')).toBeTruthy()
      expect(localStorage.getItem('u365.queryStudio.nameMode')).toBe('logical')
    })

    it('pages through results with the paging cookie and caches visited pages', async () => {
      mocks.fetchPreview
        .mockResolvedValueOnce(page([{ name: 'First' }], { moreRecords: true, nextCookie: '<cookie page="1"/>' }))
        .mockResolvedValueOnce(page([{ name: 'Second' }], { page: 2 }))
      render(<FetchPage />)
      fireEvent.click(screen.getByRole('button', { name: 'Run' }))
      await screen.findByText('First')
      const pager = () => within(screen.getByRole('navigation', { name: 'Result pages' }))
      expect((pager().getByRole('button', { name: '‹ Previous' }) as HTMLButtonElement).disabled).toBe(true)
      await waitFor(() => expect((pager().getByRole('button', { name: 'Next ›' }) as HTMLButtonElement).disabled).toBe(false))
      fireEvent.click(pager().getByRole('button', { name: 'Next ›' }))
      await screen.findByText('Second')
      expect(mocks.fetchPreview).toHaveBeenLastCalledWith(mocks.fetchPreview.mock.calls[0][0], expect.any(AbortSignal), {
        page: 2,
        cookie: '<cookie page="1"/>'
      })
      expect(pager().getByText('Page 2 · Rows 5,001–5,001')).toBeTruthy()
      expect((pager().getByRole('button', { name: 'Next ›' }) as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(pager().getByRole('button', { name: '‹ Previous' }))
      expect(screen.getByText('First')).toBeTruthy()
      expect(mocks.fetchPreview).toHaveBeenCalledTimes(2)
    })
  })
})

describe('Query Studio views and joins', () => {
  it('loads a system or personal view into the query and flags later edits', async () => {
    mocks.retrieveAttributes.mockResolvedValue({ value: [{ LogicalName: 'name', IsValidForRead: true }] })
    mocks.retrieveMultiple.mockImplementation(async ({ collection }: { collection: string }) =>
      collection === 'savedqueries'
        ? {
            value: [
              {
                savedqueryid: 's1',
                name: 'Active Accounts',
                isdefault: true,
                fetchxml:
                  '<fetch version="1.0"><entity name="account"><attribute name="name"/><link-entity name="contact" from="contactid" to="primarycontactid"/></entity></fetch>'
              }
            ]
          }
        : { value: [{ userqueryid: 'u1', name: 'Active Accounts', fetchxml: '<fetch><entity name="account"/></fetch>' }] }
    )
    render(<FetchPage />)
    const viewSelect = screen.getByLabelText('View') as HTMLSelectElement
    expect(await screen.findByRole('option', { name: 'Active Accounts (default)' })).toBeTruthy()
    expect(within(viewSelect).getByRole('group', { name: 'Personal views' })).toBeTruthy()
    fireEvent.change(viewSelect, { target: { value: 'system:s1' } })
    expect(xmlValue()).toContain('alias="contact_link"')
    expect(viewSelect.value).toBe('system:s1')
    expect(screen.queryByText('Modified')).toBeNull()
    // Same table as before: the builder must reload its metadata rather than stay disabled.
    await waitFor(() => expect((screen.getByLabelText('Search columns') as HTMLInputElement).disabled).toBe(false))
    fireEvent.change(xmlInput(), { target: { value: xmlValue().replace('name="name"', 'name="accountnumber"') } })
    expect(screen.getByText('Modified')).toBeTruthy()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.change(viewSelect, { target: { value: 'personal:u1' } })
    expect(confirm).toHaveBeenCalled()
    expect(xmlValue()).toContain('accountnumber')
    confirm.mockReturnValue(true)
    fireEvent.change(viewSelect, { target: { value: 'personal:u1' } })
    expect(xmlValue()).toBe('<fetch>\n  <entity name="account"/>\n</fetch>\n')
    expect(viewSelect.value).toBe('personal:u1')
  })

  it('adds a related table with a chosen alias and join type, then targets it', async () => {
    mocks.retrieveAttributes.mockImplementation(async (key: string) => ({
      value: [{ LogicalName: key.includes('contact') ? 'fullname' : 'accountnumber', IsValidForRead: true }]
    }))
    mocks.retrieveEntity.mockImplementation(async (key: string, _select: unknown, expand: unknown) =>
      expand
        ? key.includes('account')
          ? {
              ManyToOneRelationships: [
                {
                  SchemaName: 'account_primary_contact',
                  ReferencingEntity: 'account',
                  ReferencingAttribute: 'primarycontactid',
                  ReferencedEntity: 'contact',
                  ReferencedAttribute: 'contactid'
                }
              ],
              OneToManyRelationships: []
            }
          : { ManyToOneRelationships: [], OneToManyRelationships: [] }
        : {}
    )
    render(<FetchPage />)
    openTab('Related tables')
    const relationship = (await screen.findByLabelText('Relationship')) as HTMLSelectElement
    await waitFor(() => expect(relationship.disabled).toBe(false))
    fireEvent.change(relationship, { target: { value: 'many-to-one:account_primary_contact' } })
    const alias = screen.getByLabelText('Alias') as HTMLInputElement
    expect(alias.value).toBe('contact')
    fireEvent.change(alias, { target: { value: 'bad alias' } })
    expect((screen.getByRole('button', { name: 'Add related table' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(alias, { target: { value: 'pc' } })
    expect(screen.getByRole('button', { name: 'Outer' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Add related table' }))
    expect(xmlValue()).toContain(
      '<link-entity name="contact" from="contactid" to="primarycontactid" alias="pc" link-type="outer"/>'
    )
    expect((screen.getByLabelText('Apply to') as HTMLSelectElement).value).toBe('pc')
    openTab('Columns')
    await waitFor(() => expect(columnBox('fullname')).toBeTruthy())
  })

  it('builds nested joins with columns from the Related tables tab, up to two levels', async () => {
    const lookup = (schema: string, from: string, attribute: string, to: string) => ({
      SchemaName: schema,
      ReferencingEntity: from,
      ReferencingAttribute: attribute,
      ReferencedEntity: to,
      ReferencedAttribute: `${to}id`
    })
    const columnsFor: Record<string, string> = { account: 'accountnumber', contact: 'fullname', systemuser: 'domainname' }
    mocks.retrieveAttributes.mockImplementation(async (key: string) => ({
      value: [{ LogicalName: columnsFor[key.match(/'(\w+)'/)![1]], IsValidForRead: true }]
    }))
    const lookups: Record<string, ReturnType<typeof lookup>[]> = {
      account: [lookup('account_primary_contact', 'account', 'primarycontactid', 'contact')],
      contact: [lookup('contact_owning_user', 'contact', 'owninguser', 'systemuser')],
      systemuser: [lookup('systemuser_bu', 'systemuser', 'businessunitid', 'businessunit')]
    }
    mocks.retrieveEntity.mockImplementation(async (key: string, _select: unknown, expand: unknown) =>
      expand ? { ManyToOneRelationships: lookups[key.match(/'(\w+)'/)![1]] ?? [], OneToManyRelationships: [] } : {}
    )
    render(<FetchPage />)
    openTab('Related tables')
    const join = async (key: string) => {
      const relationship = (await builder().findByLabelText('Relationship')) as HTMLSelectElement
      await waitFor(() => expect(relationship.disabled).toBe(false))
      fireEvent.change(relationship, { target: { value: key } })
      fireEvent.click(builder().getByRole('button', { name: 'Add related table' }))
    }
    await join('many-to-one:account_primary_contact')
    // The new table opens on its columns, right in the Related tables tab.
    await waitFor(() => expect(columnBox('fullname')).toBeTruthy())
    fireEvent.click(columnBox('fullname')!)
    fireEvent.click(builder().getByRole('button', { name: 'Add column' }))
    let doc = new DOMParser().parseFromString(xmlValue(), 'application/xml')
    expect(doc.querySelector('entity > link-entity[alias="contact"] > attribute[name="fullname"]')).not.toBeNull()

    fireEvent.click(builder().getByRole('button', { name: 'Join a table' }))
    await join('many-to-one:contact_owning_user')
    await waitFor(() => expect(columnBox('domainname')).toBeTruthy())
    doc = new DOMParser().parseFromString(xmlValue(), 'application/xml')
    expect(doc.querySelector('link-entity[alias="contact"] > link-entity[alias="systemuser"]')).not.toBeNull()
    const tables = within(builder().getByRole('list', { name: 'Tables in this query' }))
    expect(tables.getAllByRole('button').map((row) => row.textContent)).toEqual([
      expect.stringContaining('Base table'),
      expect.stringContaining('contact · outer · 1 column'),
      expect.stringContaining('systemuser · outer · No columns')
    ])
    // Two levels deep: no further joins from here.
    expect(builder().queryByRole('button', { name: 'Join a table' })).toBeNull()
    expect(builder().queryByLabelText('Relationship')).toBeNull()
    expect(builder().getByRole('note').textContent).toContain('Two levels deep')
    // Picking an earlier table switches the working table back.
    fireEvent.click(tables.getAllByRole('button')[1])
    expect((screen.getByLabelText('Apply to') as HTMLSelectElement).value).toBe('contact')
  })

  it('builds AND/OR filter groups from the Filters tab', async () => {
    mocks.retrieveAttributes.mockResolvedValue({ value: [{ LogicalName: 'name', IsValidForRead: true }] })
    render(<FetchPage />)
    openTab('Filters')
    await waitFor(() => expect((screen.getByLabelText('Filter column') as HTMLSelectElement).value).toBe('name'))
    fireEvent.change(screen.getByLabelText('Filter operator'), { target: { value: 'not-null' } })
    expect(screen.getByRole('status', { name: 'Condition to add' }).textContent).toContain('name is not empty → a new AND group')
    expect(xmlValue()).not.toContain('not-null')
    fireEvent.click(screen.getByRole('button', { name: 'Add condition' }))
    expect(xmlValue()).toContain('operator="not-null"')
    fireEvent.click(screen.getByRole('button', { name: '+ OR group' }))
    expect((screen.getByLabelText('Add to group') as HTMLSelectElement).selectedOptions[0].textContent).toContain('OR group 2')
    fireEvent.change(screen.getByLabelText('Filter operator'), { target: { value: 'begins-with' } })
    fireEvent.change(screen.getByLabelText('Filter value'), { target: { value: 'A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add condition' }))
    fireEvent.change(screen.getByLabelText('Filter value'), { target: { value: 'B' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add condition' }))
    const doc = new DOMParser().parseFromString(xmlValue(), 'application/xml')
    const or = doc.querySelector('entity > filter[type="and"] > filter[type="or"]')!
    expect(Array.from(or.children).map((condition) => condition.getAttribute('value'))).toEqual(['A', 'B'])
    fireEvent.click(within(screen.getByRole('group', { name: 'Group match type' })).getByRole('button', { name: 'All (AND)' }))
    expect(xmlValue()).not.toContain('type="or"')
  })
})
