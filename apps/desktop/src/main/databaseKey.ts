import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

import { keyInvalid, keyMissing, keyUnavailable } from '@session/client'

/** The parts of Electron's `safeStorage` the key needs, so a test can stand in for the keyring. */
export interface KeySealer {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export const KEY_FILE = 'db-key.bin'
/**
 * Present while an app password is set, or being set: its database key is the password, and
 * KEY_FILE goes once the rekey to it is done. See `appPassword.ts`.
 */
export const PASSWORD_MARKER = 'db-password'
/** Where a password's removal seals the new key before the rekey to it, until that is done. */
export const NEW_KEY_FILE = 'db-key.bin.new'
const KEY_BYTES = 32
/** How a key is sealed: hex, as mobile stores it in the keychain. */
const HEX_KEY = /^[0-9a-f]{64}$/i

/** What the bridge is opened with in `dir`, and so what a discard there has to remove. */
export function databasePaths(dir: string): { dbPath: string; cacheDir: string } {
  return { dbPath: join(dir, 'session.db'), cacheDir: join(dir, 'attachments') }
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string') return code
  return error instanceof Error ? error.message : String(error)
}

/**
 * The database key for `dir`.
 *
 * libsession accepts a key but neither derives nor stores one, so custody is ours. A random
 * 32 bytes at first boot, sealed with safeStorage as hex and kept beside the database. Keys made
 * by earlier builds were sealed as base64, and are still read. The renderer
 * never sees it: it lives in the main process, which is also the only process that can load
 * the addon.
 *
 * **A key is made only when there is no key file and no database.** Anything else that goes wrong
 * is thrown as a `DatabaseKeyError` and nothing is written: a keychain that is locked today, or a
 * keyring that is not running, opens the database again tomorrow, and a key written over the old
 * one never does. Clearing past one of these is the person's choice, made on the startup-failure
 * screen: see `replaceDatabase`.
 *
 * safeStorage degrades to plaintext where there is no keyring - a bare Linux session, most
 * often - and says so. Encrypting anyway would be a claim we cannot keep; an app password is what
 * takes the key off the disk there: see `appPassword.ts`.
 */
export function resolveDatabaseKey(dir: string, sealer: KeySealer): Uint8Array {
  const key = readSealedKey(dir, KEY_FILE, sealer)
  if (key !== null) return key
  if (existsSync(databasePaths(dir).dbPath)) throw keyMissing()
  return mintDatabaseKey(dir, sealer)
}

/** The key sealed in `dir/name`, or null where there is no such file. */
export function readSealedKey(dir: string, name: string, sealer: KeySealer): Uint8Array | null {
  let stored: Buffer
  try {
    stored = readFileSync(join(dir, name))
  } catch (error) {
    const code = errorCode(error)
    if (code !== 'ENOENT') throw keyUnavailable(`${name} could not be read (${code})`)
    return null
  }

  if (!sealer.isEncryptionAvailable()) {
    // Written in plaintext where there was no keyring, so exactly the key's length. Anything else
    // was sealed by a keyring that is not there now, and may be again.
    if (stored.length !== KEY_BYTES) {
      throw keyUnavailable(
        `safeStorage is unavailable, and ${name} was sealed with it (${String(stored.length)} bytes)`,
      )
    }
    return new Uint8Array(stored)
  }

  let encoded: string
  try {
    encoded = sealer.decryptString(stored)
  } catch (error) {
    throw keyUnavailable(`safeStorage could not unseal ${name} (${errorCode(error)})`)
  }
  // Hex first: Node's base64 decoder accepts a hex string too, and reads it as the wrong bytes.
  const key = HEX_KEY.test(encoded) ? Buffer.from(encoded, 'hex') : Buffer.from(encoded, 'base64')
  if (key.length !== KEY_BYTES) {
    throw keyInvalid(`${String(key.length)} bytes, not ${String(KEY_BYTES)}`)
  }
  return new Uint8Array(key)
}

/**
 * Writes a new key for `dir`, to `name`. `wx`, so it refuses to write over a key that is there:
 * the one way a key is lost is by being replaced.
 */
export function mintDatabaseKey(dir: string, sealer: KeySealer, name = KEY_FILE): Uint8Array {
  const key = randomBytes(KEY_BYTES)
  writeFileSync(
    join(dir, name),
    sealer.isEncryptionAvailable() ? sealer.encryptString(key.toString('hex')) : key,
    { mode: 0o600, flag: 'wx' },
  )
  return new Uint8Array(key)
}

/**
 * The clear for a database whose key could not be had: deletes what the bridge's own discard
 * deletes -- the database, its -wal and -shm, and the attachment cache, keeping the service-node
 * cache beside them -- then the key, and makes a new one.
 *
 * Only ever run from a discard, which only a confirmed Clear Device sends. Every removal tolerates
 * a file already gone, so a clear that failed part way can be pressed again.
 */
export function replaceDatabase(dir: string, sealer: KeySealer): void {
  const { dbPath, cacheDir } = databasePaths(dir)
  for (const path of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, cacheDir]) {
    rmSync(path, { recursive: true, force: true })
  }
  // A password went with the database it locked.
  for (const name of [KEY_FILE, NEW_KEY_FILE, PASSWORD_MARKER]) {
    rmSync(join(dir, name), { recursive: true, force: true })
  }
  mintDatabaseKey(dir, sealer)
}
