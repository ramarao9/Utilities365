import { useState } from 'react'
import { NavLink, Outlet, useNavigate, useNavigation } from 'react-router'
import { Database, FileCode, Home, LogOut, Moon, Search, Settings, Sun, Terminal } from 'lucide-react'
import { cn } from '@/lib/cn'
import { currentTheme, setTheme, type Theme } from '@/lib/theme'
import { useSession } from '@/store/session'
import { resetDataverse } from '@/lib/dataverse'
import { isDesktop, isWebResource } from '@/lib/platform'

const nav = [
  { to: '/home', label: 'Home', Icon: Home },
  { to: '/cli', label: 'CLI', Icon: Terminal },
  { to: '/fetch', label: 'Query Studio', Icon: FileCode },
  { to: '/guid-search', label: 'GUID Search', Icon: Search }
]

export function AppShell() {
  const navigate = useNavigate()
  const navigation = useNavigation()
  const { connection, user, clear } = useSession()
  const [theme, setThemeState] = useState<Theme>(currentTheme)
  const [signOutError, setSignOutError] = useState('')

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }

  const signOut = async () => {
    setSignOutError('')
    try {
      if (connection) await window.u365.auth.signOut(connection.id)
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Sign out failed.')
      return
    }
    resetDataverse()
    clear()
    navigate('/auth', { replace: true })
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-6 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="grid size-7 place-items-center rounded-md bg-brand-600 text-xs font-bold text-white">U</span>
          <span>Utilities365</span>
        </div>

        <nav className="flex items-center gap-1">
          {nav.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                )
              }
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {connection && (
            <div className="flex items-center gap-2 text-right text-xs leading-tight">
              <Database aria-hidden className="size-4 text-slate-400" />
              <div>
                <div className="font-medium">{connection.name}</div>
                <div className="text-slate-500 dark:text-slate-400">{user?.username ?? 'Application user'}</div>
              </div>
            </div>
          )}
          {isDesktop && (
            <NavLink
              to="/settings"
              aria-label="Settings"
              title="Settings"
              className={({ isActive }) =>
                cn(
                  'rounded-md p-2 transition-colors',
                  isActive
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100'
                    : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                )
              }
            >
              <Settings aria-hidden className="size-4" />
            </NavLink>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          {!isWebResource && (
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <LogOut aria-hidden className="size-4" />
              Sign out
            </button>
          )}
        </div>
      </header>

      {signOutError && (
        <p role="alert" className="px-4 py-2 text-sm text-red-600">
          {signOutError}
        </p>
      )}

      <div
        aria-hidden
        className={cn(
          'h-0.5 bg-brand-500 transition-opacity',
          navigation.state === 'loading' ? 'animate-pulse opacity-100' : 'opacity-0'
        )}
      />

      <main className="min-h-0 flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  )
}
