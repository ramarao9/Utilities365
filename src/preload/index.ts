import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type IpcResult, type U365Api } from '@shared/ipc'

/** Error thrown in the renderer when a main-process call fails. */
class U365Error extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'U365Error'
  }
}

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (result.ok) return result.value
  throw new U365Error(result.error.code, result.error.message)
}

const api: U365Api = {
  app: {
    info: () => call(IPC.appInfo)
  },
  connections: {
    list: () => call(IPC.connectionsList),
    remove: (id) => call(IPC.connectionsRemove, id)
  },
  auth: {
    signIn: (request) => call(IPC.authSignIn, request),
    getToken: (connectionId) => call(IPC.authGetToken, connectionId),
    signOut: (connectionId) => call(IPC.authSignOut, connectionId),
    cancel: () => call(IPC.authCancel)
  },
  clipboard: {
    writeText: (text) => call(IPC.clipboardWrite, text)
  },
  shell: {
    openExternal: (url) => call(IPC.shellOpenExternal, url)
  },
  ai: {
    getSettings: () => call(IPC.aiGetSettings),
    saveSettings: (input) => call(IPC.aiSaveSettings, input),
    test: (request) => call(IPC.aiTest, request),
    detectFoundry: () => call(IPC.aiDetectFoundry),
    startFoundry: () => call(IPC.aiStartFoundry),
    loadModel: (model) => call(IPC.aiLoadModel, model),
    chat: (request) => call(IPC.aiChat, request),
    cancel: (requestId) => call(IPC.aiCancel, requestId)
  }
}

contextBridge.exposeInMainWorld('u365', api)
