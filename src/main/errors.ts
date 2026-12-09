import type { IpcErrorPayload } from '@shared/ipc'

/** An error whose message is safe to show to the user. */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'AppError'
  }
}

/** MSAL error codes that mean the user simply closed / abandoned sign-in. */
const CANCELLED_CODES = new Set(['user_cancelled', 'access_denied', 'authentication_canceled'])

export function toIpcError(err: unknown): IpcErrorPayload {
  if (err instanceof AppError) return { code: err.code, message: err.message }

  const e = err as { errorCode?: string; errorMessage?: string; message?: string; name?: string }
  if (e?.errorCode) {
    if (CANCELLED_CODES.has(e.errorCode)) {
      return { code: 'auth_cancelled', message: 'Sign-in was cancelled.' }
    }
    // MSAL errors: errorMessage carries the AADSTS text, which is useful and contains no secrets.
    return { code: `msal_${e.errorCode}`, message: firstLine(e.errorMessage || e.message || e.errorCode) }
  }

  console.error('[u365] unexpected error', err)
  return { code: 'unexpected', message: 'Something went wrong. See the application log for details.' }
}

function firstLine(text: string): string {
  return text.split(/\r?\n/)[0]?.trim() ?? text
}
