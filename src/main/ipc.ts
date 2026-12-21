import { app, clipboard, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { IPC, type IpcResult } from '@shared/ipc'
import type { AuthService } from './auth/authService'
import { listConnections, toSummary } from './connections'
import { AppError, toIpcError } from './errors'
import { isTrustedRendererUrl } from './security'
import * as ai from './ai/service'
import { getAiSettings, saveAiSettings } from './ai/settings'
import {
  parseAiChatRequest,
  parseAiSettingsInput,
  parseAiTestRequest,
  parseExternalUrl,
  parseId,
  parseModelName,
  parseRequestId,
  parseSignInRequest,
  parseText
} from './validation'

type Handler = (...args: unknown[]) => unknown

function handle(channel: string, handler: Handler): void {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<IpcResult<unknown>> => {
    try {
      // Only our own top-level page may call into the main process.
      if (!event.senderFrame || event.senderFrame.parent || !isTrustedRendererUrl(event.senderFrame.url)) {
        throw new AppError('forbidden', 'Untrusted sender.')
      }
      return { ok: true, value: await handler(...args) }
    } catch (err) {
      return { ok: false, error: toIpcError(err) }
    }
  })
}

export function registerIpcHandlers(auth: AuthService): void {
  handle(IPC.appInfo, () => ({ version: app.getVersion(), platform: process.platform }))

  handle(IPC.connectionsList, () =>
    listConnections()
      .map(toSummary)
      .sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '') || a.name.localeCompare(b.name))
  )
  handle(IPC.connectionsRemove, (id) => auth.forget(parseId(id)))

  handle(IPC.authSignIn, (request) => auth.signIn(parseSignInRequest(request)))
  handle(IPC.authGetToken, (id) => auth.getToken(parseId(id)))
  handle(IPC.authSignOut, (id) => auth.signOut(parseId(id)))
  handle(IPC.authCancel, () => auth.cancel())

  handle(IPC.clipboardWrite, (text) => clipboard.writeText(parseText(text)))
  handle(IPC.shellOpenExternal, (url) => shell.openExternal(parseExternalUrl(url)))

  handle(IPC.aiGetSettings, () => getAiSettings())
  handle(IPC.aiSaveSettings, (input) => saveAiSettings(parseAiSettingsInput(input)))
  handle(IPC.aiTest, (request) => ai.testEndpoint(parseAiTestRequest(request)))
  handle(IPC.aiDetectFoundry, () => ai.detect())
  handle(IPC.aiStartFoundry, () => ai.start())
  handle(IPC.aiLoadModel, (model) => ai.ensureModelLoaded(parseModelName(model)))
  handle(IPC.aiChat, (request) => ai.chat(parseAiChatRequest(request)))
  handle(IPC.aiCancel, (id) => ai.cancel(parseRequestId(id)))
}
