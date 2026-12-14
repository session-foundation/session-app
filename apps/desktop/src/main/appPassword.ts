import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  databasePaths,
  KEY_FILE,
  mintDatabaseKey,
  NEW_KEY_FILE,
  PASSWORD_MARKER,
  readSealedKey,
  resolveDatabaseKey,
  type KeySealer,
} from './databaseKey'

/** What a database opens with: the random key kept sealed beside it, or the person's password. */
export type DatabaseKey = { rawKey: Uint8Array } | { password: string }

/** The addon's two calls on a closed database, so a test can stand in for libsession. */
export interface DatabaseRekeyer {
  rekey(dbPath: string, from: DatabaseKey, to: DatabaseKey): Promise<void>
  opensWith(dbPath: string, key: DatabaseKey): Promise<boolean>
}

/** How the database in a directory is to be opened at startup. */
export type DatabaseOpening = { kind: 'key'; rawKey: Uint8Array } | { kind: 'password' }

const marker = (dir: string) => join(dir, PASSWORD_MARKER)

function remove(dir: string, name: string): void {
  rmSync(join(dir, name), { force: true })
}

/**
 * How to open the database in `dir`: with its key, or by asking for its password.
 *
 * **Every step of setting and removing a password leaves a state this reads back.** A rekey is
 * one transaction, so after a crash exactly one key opens the database, and the files beside it
 * say which two it can be:
 *
 * - no marker: the key, as before there were passwords;
 * - the marker and NEW_KEY_FILE: a removal stopped. The new key if it opens, and the removal is
 *   finished here; the password if not;
 * - the marker and KEY_FILE: a setting stopped. The key if it still opens, and the password never
 *   took; the password if not, and the key goes once the password has opened it;
 * - the marker alone: the password.
 *
 * Throws what `resolveDatabaseKey` throws for a key that cannot be had.
 */
export async function resolveDatabaseOpening(
  dir: string,
  sealer: KeySealer,
  rekeyer: DatabaseRekeyer,
): Promise<DatabaseOpening> {
  if (!existsSync(marker(dir))) return { kind: 'key', rawKey: resolveDatabaseKey(dir, sealer) }
  const { dbPath } = databasePaths(dir)

  const fresh = readSealedKey(dir, NEW_KEY_FILE, sealer)
  if (fresh !== null) {
    if (await rekeyer.opensWith(dbPath, { rawKey: fresh })) {
      finishRemoval(dir)
      return { kind: 'key', rawKey: fresh }
    }
    remove(dir, NEW_KEY_FILE)
    return { kind: 'password' }
  }

  const old = readSealedKey(dir, KEY_FILE, sealer)
  if (old !== null && (await rekeyer.opensWith(dbPath, { rawKey: old }))) {
    remove(dir, PASSWORD_MARKER)
    return { kind: 'key', rawKey: old }
  }
  return { kind: 'password' }
}

/** Whether a password is set for the database in `dir`. */
export function passwordIsSet(dir: string): boolean {
  return existsSync(marker(dir))
}

/**
 * Whether `password` opens the database in `dir`. Once it does, a key left from a setting that
 * stopped after its rekey is deleted: it opens nothing now, and the setting is finished.
 */
export async function unlocks(
  dir: string,
  password: string,
  rekeyer: DatabaseRekeyer,
): Promise<boolean> {
  if (!(await rekeyer.opensWith(databasePaths(dir).dbPath, { password }))) return false
  remove(dir, KEY_FILE)
  return true
}

/**
 * Locks the database in `dir`, which `rawKey` opens, with `password`. The bridge is closed first.
 *
 * The marker first and the key last: stopped anywhere, `resolveDatabaseOpening` finds the key
 * still opening it or the password opening it, and nothing in between.
 */
export async function setPassword(
  dir: string,
  rawKey: Uint8Array,
  password: string,
  rekeyer: DatabaseRekeyer,
): Promise<void> {
  const { dbPath } = databasePaths(dir)
  writeFileSync(marker(dir), '', { mode: 0o600 })
  try {
    await rekeyer.rekey(dbPath, { rawKey }, { password })
  } catch (error) {
    // Asked rather than assumed: a failure after the rekey's commit leaves the password in force,
    // and dropping the marker then would leave nothing to ask for it with.
    if (await rekeyer.opensWith(dbPath, { rawKey })) {
      remove(dir, PASSWORD_MARKER)
      throw error
    }
  }
  remove(dir, KEY_FILE)
}

/** From `current` to `next`. Stopped part way, `current` still opens the database. */
export async function changePassword(
  dir: string,
  current: string,
  next: string,
  rekeyer: DatabaseRekeyer,
): Promise<void> {
  await rekeyer.rekey(databasePaths(dir).dbPath, { password: current }, { password: next })
}

/**
 * Takes the password `current` off the database in `dir`, onto a new key sealed as KEY_FILE was:
 * not the old one, which may have been copied while it was on the disk.
 *
 * The new key is written before the rekey to it, so that stopped anywhere the files say which
 * two keys it can be. Returns the key for the bridge to open with.
 */
export async function removePassword(
  dir: string,
  current: string,
  sealer: KeySealer,
  rekeyer: DatabaseRekeyer,
): Promise<Uint8Array> {
  // Left by a removal that failed: it opens nothing, or the start would have finished it.
  remove(dir, NEW_KEY_FILE)
  const { dbPath } = databasePaths(dir)
  const rawKey = mintDatabaseKey(dir, sealer, NEW_KEY_FILE)
  try {
    await rekeyer.rekey(dbPath, { password: current }, { rawKey })
  } catch (error) {
    // As in `setPassword`: the new key may be in force after a failure past the rekey's commit.
    if (!(await rekeyer.opensWith(dbPath, { rawKey }))) {
      remove(dir, NEW_KEY_FILE)
      throw error
    }
  }
  finishRemoval(dir)
  return rawKey
}

function finishRemoval(dir: string): void {
  renameSync(join(dir, NEW_KEY_FILE), join(dir, KEY_FILE))
  remove(dir, PASSWORD_MARKER)
}
