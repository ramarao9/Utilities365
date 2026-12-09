import { join } from 'node:path'
import { app, BrowserWindow, Menu, nativeTheme } from 'electron'
import { AuthService } from './auth/authService'
import { registerIpcHandlers } from './ipc'
import { migrateFromV1 } from './migrateV1'
import { hardenSession, hardenWebContents, isDev, registerAppScheme, rendererUrl, serveAppScheme } from './security'

// Electron security checklist: https://www.electronjs.org/docs/latest/tutorial/security
app.enableSandbox()
registerAppScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let mainWindow: BrowserWindow | null = null

  const createWindow = (): void => {
    mainWindow = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 900,
      minHeight: 600,
      show: false,
      title: 'Utilities365',
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b1120' : '#f8fafc',
      autoHideMenuBar: true,
      icon: join(import.meta.dirname, '../../resources/icon.png'),
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        devTools: isDev
      }
    })

    mainWindow.once('ready-to-show', () => mainWindow?.show())
    mainWindow.on('closed', () => {
      mainWindow = null
    })

    void mainWindow.loadURL(rendererUrl)
    if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' })
  }

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.on('web-contents-created', (_event, contents) => hardenWebContents(contents))

  app.whenReady().then(() => {
    // macOS needs the default menu for copy/paste shortcuts.
    if (!isDev && process.platform !== 'darwin') Menu.setApplicationMenu(null)
    serveAppScheme()
    hardenSession()

    try {
      migrateFromV1()
    } catch (err) {
      console.error('[u365] v1 migration failed', err)
    }

    registerIpcHandlers(new AuthService())
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
