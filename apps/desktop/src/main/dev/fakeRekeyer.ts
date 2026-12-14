import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { DatabaseKey, DatabaseRekeyer } from '../appPassword'

/** Which key the fake's database is under, kept across launches as libsession's file would be. */
const KEY_FILE = 'fake-database-key'

/** A key's fingerprint: what is written down is never the key or the password itself. */
function fingerprint(key: DatabaseKey): string {
  const hash = createHash('sha256')
  if ('rawKey' in key) hash.update('raw:').update(key.rawKey)
  else hash.update('password:').update(key.password)
  return hash.digest('hex')
}

/**
 * The addon's calls on a closed database, for the fake, which has none: a file in `dir` says which
 * key the database would be under. Enough for the app password to be set, unlocked across a
 * relaunch, changed and removed in an end-to-end run without the addon.
 */
export function fakeRekeyer(dir: string): DatabaseRekeyer & { adopt(key: DatabaseKey): void } {
  const path = join(dir, KEY_FILE)
  const current = (): string | null => {
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return null
    }
  }
  const opensWith = (key: DatabaseKey) => current() === fingerprint(key)
  return {
    /** The database is under `key` from now: on a first start, and after a clear. */
    adopt(key) {
      writeFileSync(path, fingerprint(key), { mode: 0o600 })
    },
    opensWith: (_dbPath, key) => Promise.resolve(opensWith(key)),
    rekey(_dbPath, from, to) {
      if (!opensWith(from)) {
        return Promise.reject(
          Object.assign(new Error('the key given does not open the database'), {
            code: 'wrongKey',
          }),
        )
      }
      writeFileSync(path, fingerprint(to), { mode: 0o600 })
      return Promise.resolve()
    },
  }
}
