// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ clear: vi.fn(), navigate: vi.fn(), reset: vi.fn() }))
vi.mock('react-router', () => ({
  NavLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  Outlet: () => null,
  useNavigate: () => mocks.navigate,
  useNavigation: () => ({ state: 'idle' })
}))
vi.mock('@/store/session', () => ({
  useSession: () => ({ connection: { id: 'connection' }, user: null, clear: mocks.clear })
}))
vi.mock('@/lib/dataverse', () => ({ resetDataverse: mocks.reset }))
vi.mock('@/lib/theme', () => ({ currentTheme: () => 'light', setTheme: vi.fn() }))
import { AppShell } from './AppShell'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  Reflect.deleteProperty(window, 'u365')
})

describe('sign out', () => {
  it('keeps the session and reports a failure', async () => {
    const signOut = vi.fn().mockRejectedValue(new Error('Sign-out was cancelled'))
    Object.defineProperty(window, 'u365', { configurable: true, value: { auth: { signOut } } })
    render(<AppShell />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sign-out was cancelled'))
    expect(mocks.clear).not.toHaveBeenCalled()
    expect(mocks.reset).not.toHaveBeenCalled()
  })

  it('clears the session after a successful sign-out', async () => {
    const signOut = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window, 'u365', { configurable: true, value: { auth: { signOut } } })
    render(<AppShell />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/auth', { replace: true }))
    expect(mocks.clear).toHaveBeenCalledOnce()
    expect(mocks.reset).toHaveBeenCalledOnce()
  })
})
