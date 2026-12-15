// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConnectionSummary } from '@shared/ipc'

const connections: ConnectionSummary[] = [
  { id: '1', name: 'Development', orgUrl: 'https://dev.crm.dynamics.com', username: 'Alice', authType: 'interactive', appId: '', authority: '', remember: true, hasSecret: false },
  { id: '2', name: 'Production', orgUrl: 'https://prod.crm.dynamics.com', username: 'Bob', authType: 'interactive', appId: '', authority: '', remember: true, hasSecret: false }
]

vi.mock('react-router', () => ({
  useLoaderData: () => connections,
  useNavigate: () => vi.fn(),
  useRevalidator: () => ({ revalidate: vi.fn() })
}))
vi.mock('@/lib/dataverse', () => ({ resetDataverse: vi.fn(), retrieveAll: vi.fn() }))
vi.mock('@/store/session', () => ({ useSession: () => vi.fn() }))

import { AuthPage } from './AuthPage'

afterEach(cleanup)

describe('saved connection search', () => {
  it('matches names, URLs and usernames without losing connection actions', () => {
    render(<AuthPage />)
    const search = screen.getByRole('searchbox', { name: 'Search saved connections' })
    for (const term of ['develop', 'DEV.CRM', 'alice']) {
      fireEvent.change(search, { target: { value: term } })
      expect(screen.getByText('Development')).toBeTruthy()
      expect(screen.queryByText('Production')).toBeNull()
      expect(screen.getByRole('button', { name: 'Edit Development' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Remove Development' })).toBeTruthy()
    }
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(screen.getByRole('status').textContent).toContain('No matching connections')
    fireEvent.change(search, { target: { value: '' } })
    expect(screen.getByText('Production')).toBeTruthy()
  })
})
