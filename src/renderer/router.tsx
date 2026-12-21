import { createHashRouter, redirect } from 'react-router'
import { AppShell } from '@/components/AppShell'
import { RouteError } from '@/components/RouteError'
import { isSignedIn } from '@/store/session'

const requireSession = () => (isSignedIn() ? null : redirect('/auth'))

export const router = createHashRouter([
  {
    path: '/auth',
    lazy: {
      loader: async () => (await import('@/routes/auth/AuthPage')).authLoader,
      Component: async () => (await import('@/routes/auth/AuthPage')).AuthPage
    }
  },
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
      { path: 'settings', lazy: { Component: async () => (await import('@/routes/settings/SettingsPage')).SettingsPage } },
      {
        path: 'guid-search',
        lazy: {
          loader: async () => (await import('@/routes/guid-search/GuidSearchPage')).guidSearchLoader,
          Component: async () => (await import('@/routes/guid-search/GuidSearchPage')).GuidSearchPage
        }
      }
    ]
  },
  { path: '*', loader: () => redirect('/auth') }
])
