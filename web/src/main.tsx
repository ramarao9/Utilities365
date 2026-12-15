import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, redirect, RouterProvider } from 'react-router'
import { AppShell } from '@/components/AppShell'
import { RouteError } from '@/components/RouteError'
import { applyTheme } from '@/lib/theme'
import { isSignedIn, useSession } from '@/store/session'
import { installBrowserPlatform } from './platform'
import { hostSession, type HostContext } from './host'
import './styles.css'

declare const __WEB_RESOURCE__: boolean

declare global {
  interface Window {
    GetGlobalContext?: () => HostContext
  }
}

function start(): void {
  installBrowserPlatform()
  if (__WEB_RESOURCE__) {
    useSession.getState().setSession(hostSession(window.GetGlobalContext?.(), window.location.origin))
  }
  const requireSession = () => (isSignedIn() ? null : redirect('/auth'))
  const router = createHashRouter([
    ...(__WEB_RESOURCE__
      ? []
      : [
          {
            path: '/auth',
            lazy: { Component: async () => (await import('./BrowserAuth')).BrowserAuth }
          }
        ]),
    {
      path: '/',
      Component: AppShell,
      ErrorBoundary: RouteError,
      loader: requireSession,
      children: [
        { index: true, loader: () => redirect('/home') },
        { path: 'home', lazy: { Component: async () => (await import('@/routes/home/HomePage')).HomePage } },
        { path: 'cli', lazy: { Component: async () => (await import('@/routes/cli/CliPage')).CliPage } },
        { path: 'fetch', lazy: { Component: async () => (await import('@/routes/fetch/FetchPage')).FetchPage } },
        {
          path: 'guid-search',
          lazy: {
            loader: async () => (await import('@/routes/guid-search/GuidSearchPage')).guidSearchLoader,
            Component: async () => (await import('@/routes/guid-search/GuidSearchPage')).GuidSearchPage
          }
        }
      ]
    },
    { path: '*', loader: () => redirect(__WEB_RESOURCE__ ? '/home' : '/auth') }
  ])
  applyTheme()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>
  )
}

try {
  start()
} catch (error) {
  const root = document.getElementById('root')
  if (root) root.textContent = error instanceof Error ? error.message : 'Unable to start Utilities365.'
}
