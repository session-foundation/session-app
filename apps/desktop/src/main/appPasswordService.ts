import type { BrowserWindow } from 'electron'

import type { AppPasswordStatus, DatabaseKeyStorage } from '@session/basic-types'

import {
  changePassword,
  passwordIsSet,
  removePassword,
  setPassword,
  unlocks,
  type DatabaseKey,
  type DatabaseRekeyer,
} from './appPassword'
import type { Bridge } from './bridge'
import { databasePaths, resolveDatabaseKey, type KeySealer } from './databaseKey'
import type { LockableBridge } from './lockableBridge'
import { isFromAppFrame } from './security'

/** The parts of Electron's `safeStorage` that say how the key is kept, so a test can stand in. */
export interface KeyStorageProbe extends KeySealer {
  /** Linux only: which keyring safeStorage uses, `basic_text` when there is none. */
  getSelectedStorageBackend?: () => string
}

/** How the key is kept while no password is set: what the banner's password page says it adds. */
export function keyStorage(probe: KeyStorageProbe, platform: NodeJS.Platform): DatabaseKeyStorage {
  if (!probe.isEncryptionAvailable()) return 'unsealed'
  if (platform === 'darwin') return 'keychain'
  if (platform === 'linux' && probe.getSelectedStorageBackend?.() === 'basic_text')
    return 'unsealed'
  return 'filesOnly'
}

export interface AppPasswordDeps {
  dir: string
  bridge: LockableBridge
  open: (key: DatabaseKey) => Promise<Bridge>
  rekeyer: DatabaseRekeyer
  sealer: KeyStorageProbe
  platform: NodeJS.Platform
}

/** A swap's outcome: what it returns, or what it threw once the database was open again. */
type Outcome<T> = { ok: true; value: T } | { ok: false; error: unknown }

/**
 * What the renderer's `AppPasswordPort` reaches, in main: each change closes the bridge, rekeys
 * the database and puts a bridge on the new key in place, with requests held meanwhile, so the
 * app carries on behind a spinner. Where a rekey fails, the bridge is opened again on whichever
 * key is in force, and the failure is thrown after.
 */
export function appPasswordService({
  dir,
  bridge,
  open,
  rekeyer,
  sealer,
  platform,
}: AppPasswordDeps) {
  const { dbPath } = databasePaths(dir)

  async function run<T>(
    change: (current: Bridge | null) => Promise<Outcome<T> & { bridge: Bridge | null }>,
  ): Promise<T> {
    const outcome = await bridge.swap(async (current) => {
      const done = await change(current)
      return { bridge: done.bridge, result: done }
    })
    if (!outcome.ok) throw outcome.error
    return outcome.value
  }

  /** The bridge on whichever of `keys` opens the database, trying them in order. */
  async function reopen(...keys: DatabaseKey[]): Promise<Bridge> {
    for (const key of keys) if (await rekeyer.opensWith(dbPath, key)) return open(key)
    throw new Error('no key opens the database after a failed rekey')
  }

  return {
    status(): AppPasswordStatus {
      return { set: passwordIsSet(dir), keyStorage: keyStorage(sealer, platform) }
    },

    unlock(password: string): Promise<boolean> {
      return run(async (current) => {
        if (current !== null) return { ok: true, value: true, bridge: current }
        if (!(await unlocks(dir, password, rekeyer)))
          return { ok: true, value: false, bridge: null }
        return { ok: true, value: true, bridge: await open({ password }) }
      })
    },

    set(password: string): Promise<void> {
      return run(async (current) => {
        const rawKey = resolveDatabaseKey(dir, sealer)
        current?.close()
        try {
          await setPassword(dir, rawKey, password, rekeyer)
          return { ok: true, value: undefined, bridge: await open({ password }) }
        } catch (error) {
          return { ok: false, error, bridge: await reopen({ rawKey }, { password }) }
        }
      })
    },

    async change(currentPassword: string, next: string): Promise<boolean> {
      // Asked while the bridge stays open: a mistyped password closes nothing.
      if (!(await rekeyer.opensWith(dbPath, { password: currentPassword }))) return false
      return run(async (current) => {
        current?.close()
        try {
          await changePassword(dir, currentPassword, next, rekeyer)
          return { ok: true, value: true, bridge: await open({ password: next }) }
        } catch (error) {
          return {
            ok: false,
            error,
            bridge: await reopen({ password: next }, { password: currentPassword }),
          }
        }
      })
    },

    check(password: string): Promise<boolean> {
      return rekeyer.opensWith(dbPath, { password })
    },

    async remove(currentPassword: string): Promise<boolean> {
      if (!(await rekeyer.opensWith(dbPath, { password: currentPassword }))) return false
      return run(async (current) => {
        current?.close()
        try {
          const rawKey = await removePassword(dir, currentPassword, sealer, rekeyer)
          return { ok: true, value: true, bridge: await open({ rawKey }) }
        } catch (error) {
          // `removePassword` leaves the password in force when it throws.
          return { ok: false, error, bridge: await reopen({ password: currentPassword }) }
        }
      })
    },
  }
}

export type AppPasswordService = ReturnType<typeof appPasswordService>

/** Longer than anybody types, short enough that hashing it costs nothing extra. */
const MAX_PASSWORD_LENGTH = 1024

function password(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_PASSWORD_LENGTH)
    throw new Error('not a password')
  return value
}

/**
 * The app password's calls, on `window`'s own `ipc`, from the app's frame only. A password is
 * renderer input like any other, so each is checked to be one before it reaches the database.
 */
export function serveAppPassword(
  window: BrowserWindow,
  appUrl: string,
  current: () => AppPasswordService | null,
): void {
  /** Null where the bridge could not be made, until a clear opens one. */
  const service = (): AppPasswordService => {
    const answering = current()
    if (answering === null) throw new Error('there is no database to protect')
    return answering
  }
  const { ipc } = window.webContents
  ipc.handle('app-password:status', (event) => {
    if (!isFromAppFrame(event.senderFrame, appUrl)) return null
    return service().status()
  })
  ipc.handle('app-password:unlock', (event, value: unknown) => {
    if (!isFromAppFrame(event.senderFrame, appUrl)) return false
    return service().unlock(password(value))
  })
  ipc.handle('app-password:set', async (event, value: unknown) => {
    if (!isFromAppFrame(event.senderFrame, appUrl)) throw new Error('not from the app')
    await service().set(password(value))
  })
  ipc.handle('app-password:change', (event, current: unknown, next: unknown) => {
    if (!isFromAppFrame(event.senderFrame, appUrl)) return false
    return service().change(password(current), password(next))
  })
  ipc.handle('app-password:check', (event, value: unknown) => {
    if (!isFromAppFrame(event.senderFrame, appUrl)) return false
    return service().check(password(value))
  })
  ipc.handle('app-password:remove', (event, current: unknown) => {
    if (!isFromAppFrame(event.senderFrame, appUrl)) return false
    return service().remove(password(current))
  })
}
