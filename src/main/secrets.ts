import { safeStorage } from 'electron'

/**
 * OS-backed encryption for data at rest (DPAPI on Windows, Keychain on macOS,
 * libsecret/kwallet on Linux).
 *
 * On Linux without a secret service Electron falls back to a hard-coded key
 * ("basic_text"); we treat that as "not available" so nothing sensitive is
 * written to disk in a recoverable form.
 */
export function canEncrypt(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false
  return true
}

export function encrypt(plainText: string): string {
  return safeStorage.encryptString(plainText).toString('base64')
}

export function decrypt(cipherText: string): string {
  return safeStorage.decryptString(Buffer.from(cipherText, 'base64'))
}
