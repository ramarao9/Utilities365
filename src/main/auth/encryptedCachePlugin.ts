import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ICachePlugin, TokenCacheContext } from '@azure/msal-node'
import { decrypt, encrypt } from '../secrets'

/**
 * MSAL token cache persisted to disk encrypted with Electron safeStorage
 * (DPAPI / Keychain / libsecret). The file is written atomically and is
 * unreadable to other OS users and to anyone copying it to another machine.
 */
export function createEncryptedCachePlugin(filePath: string): ICachePlugin {
  return {
    async beforeCacheAccess(context: TokenCacheContext) {
      let cipher: string
      try {
        cipher = await readFile(filePath, 'utf8')
      } catch {
        return // no cache yet
      }
      try {
        context.tokenCache.deserialize(decrypt(cipher))
      } catch (err) {
        // Corrupt or encrypted for another OS user/key: start fresh.
        console.warn('[u365] discarding unreadable token cache', (err as Error).message)
        await rm(filePath, { force: true })
      }
    },

    async afterCacheAccess(context: TokenCacheContext) {
      if (!context.cacheHasChanged) return
      await mkdir(dirname(filePath), { recursive: true })
      const tmp = `${filePath}.tmp`
      await writeFile(tmp, encrypt(context.tokenCache.serialize()), { encoding: 'utf8', mode: 0o600 })
      await rename(tmp, filePath)
    }
  }
}
