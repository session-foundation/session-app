import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  changePassword,
  passwordIsSet,
  removePassword,
  resolveDatabaseOpening,
  setPassword,
  unlocks,
  type DatabaseKey,
  type DatabaseRekeyer,
} from '#src/main/appPassword'
import { mintDatabaseKey, type KeySealer } from '#src/main/databaseKey'

/** A keyring that seals by prefixing, as databaseKey.test.ts's does. */
const keyring: KeySealer = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`sealed:${text}`),
  decryptString: (sealed) => sealed.toString().slice('sealed:'.length),
}

function same(a: DatabaseKey, b: DatabaseKey): boolean {
  if ('password' in a) return 'password' in b && a.password === b.password
  return 'rawKey' in b && Buffer.from(a.rawKey).equals(Buffer.from(b.rawKey))
}

/**
 * A database that knows which key it is under, standing in for libsession. `failRekey` makes the
 * next rekey throw, before its commit (the key unchanged) or after it (the key changed).
 */
function database(key: DatabaseKey) {
  const state = {
    key,
    failRekey: null as 'before' | 'after' | null,
  }
  const rekeyer: DatabaseRekeyer = {
    rekey: (_path, from, to) => {
      if (!same(from, state.key)) return Promise.reject(new Error('wrong key'))
      const failing = state.failRekey
      state.failRekey = null
      if (failing === 'before') return Promise.reject(new Error('stopped before the commit'))
      state.key = to
      if (failing === 'after') return Promise.reject(new Error('stopped after the commit'))
      return Promise.resolve()
    },
    opensWith: (_path, candidate) => Promise.resolve(same(candidate, state.key)),
  }
  return { state, rekeyer }
}

/** A data directory with a sealed key, and a database under it. */
function installed() {
  const dir = mkdtempSync(join(tmpdir(), 'app-password-'))
  const rawKey = mintDatabaseKey(dir, keyring)
  writeFileSync(join(dir, 'session.db'), 'pages')
  return { dir, rawKey, ...database({ rawKey }) }
}

const has = (dir: string, name: string) => existsSync(join(dir, name))

describe('the desktop app password', () => {
  it('opens with the key while no password is set', async () => {
    const { dir, rawKey, rekeyer } = installed()
    expect(passwordIsSet(dir)).toBe(false)
    expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'key', rawKey })
  })

  it('once set, asks for it, and leaves no key on the disk', async () => {
    const { dir, rawKey, state, rekeyer } = installed()
    await setPassword(dir, rawKey, 'hunter22', rekeyer)
    expect(state.key).toEqual({ password: 'hunter22' })
    expect(has(dir, 'db-key.bin')).toBe(false)
    expect(passwordIsSet(dir)).toBe(true)
    expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'password' })
    expect(await unlocks(dir, 'wrong', rekeyer)).toBe(false)
    expect(await unlocks(dir, 'hunter22', rekeyer)).toBe(true)
  })

  it('changes from one password to another', async () => {
    const { dir, rawKey, rekeyer } = installed()
    await setPassword(dir, rawKey, 'hunter22', rekeyer)
    await changePassword(dir, 'hunter22', 'correct horse', rekeyer)
    expect(await unlocks(dir, 'hunter22', rekeyer)).toBe(false)
    expect(await unlocks(dir, 'correct horse', rekeyer)).toBe(true)
    await expect(changePassword(dir, 'hunter22', 'other', rekeyer)).rejects.toThrow('wrong key')
  })

  it('once removed, opens with a new key, not the one copied before', async () => {
    const { dir, rawKey, state, rekeyer } = installed()
    await setPassword(dir, rawKey, 'hunter22', rekeyer)
    const fresh = await removePassword(dir, 'hunter22', keyring, rekeyer)
    expect(Buffer.from(fresh).equals(Buffer.from(rawKey))).toBe(false)
    expect(state.key).toEqual({ rawKey: fresh })
    expect(passwordIsSet(dir)).toBe(false)
    expect(has(dir, 'db-key.bin.new')).toBe(false)
    expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({
      kind: 'key',
      rawKey: fresh,
    })
  })

  it('refuses a removal with the wrong password, and keeps the password', async () => {
    const { dir, rawKey, rekeyer } = installed()
    await setPassword(dir, rawKey, 'hunter22', rekeyer)
    await expect(removePassword(dir, 'wrong', keyring, rekeyer)).rejects.toThrow('wrong key')
    expect(has(dir, 'db-key.bin.new')).toBe(false)
    expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'password' })
  })

  describe('stopped part way, opens with whichever key is in force', () => {
    it('a setting that failed before its rekey committed keeps the key', async () => {
      const { dir, rawKey, state, rekeyer } = installed()
      state.failRekey = 'before'
      await expect(setPassword(dir, rawKey, 'hunter22', rekeyer)).rejects.toThrow()
      expect(passwordIsSet(dir)).toBe(false)
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'key', rawKey })
    })

    it('a setting that failed after its rekey committed is finished', async () => {
      const { dir, rawKey, state, rekeyer } = installed()
      state.failRekey = 'after'
      await setPassword(dir, rawKey, 'hunter22', rekeyer)
      expect(has(dir, 'db-key.bin')).toBe(false)
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'password' })
    })

    it('a setting the process died in before its rekey keeps the key', async () => {
      const { dir, rawKey, rekeyer } = installed()
      writeFileSync(join(dir, 'db-password'), '')
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'key', rawKey })
      expect(passwordIsSet(dir)).toBe(false)
    })

    it('a setting the process died in after its rekey asks, and drops the key once unlocked', async () => {
      const { dir, state, rekeyer } = installed()
      writeFileSync(join(dir, 'db-password'), '')
      state.key = { password: 'hunter22' }
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'password' })
      expect(has(dir, 'db-key.bin')).toBe(true)
      expect(await unlocks(dir, 'hunter22', rekeyer)).toBe(true)
      expect(has(dir, 'db-key.bin')).toBe(false)
    })

    it('a removal that failed before its rekey committed keeps the password', async () => {
      const { dir, rawKey, state, rekeyer } = installed()
      await setPassword(dir, rawKey, 'hunter22', rekeyer)
      state.failRekey = 'before'
      await expect(removePassword(dir, 'hunter22', keyring, rekeyer)).rejects.toThrow()
      expect(has(dir, 'db-key.bin.new')).toBe(false)
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'password' })
    })

    it('a removal that failed after its rekey committed is finished', async () => {
      const { dir, rawKey, state, rekeyer } = installed()
      await setPassword(dir, rawKey, 'hunter22', rekeyer)
      state.failRekey = 'after'
      const fresh = await removePassword(dir, 'hunter22', keyring, rekeyer)
      expect(passwordIsSet(dir)).toBe(false)
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({
        kind: 'key',
        rawKey: fresh,
      })
    })

    it('a removal the process died in before its rekey keeps the password', async () => {
      const { dir, rawKey, rekeyer } = installed()
      await setPassword(dir, rawKey, 'hunter22', rekeyer)
      mintDatabaseKey(dir, keyring, 'db-key.bin.new')
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({ kind: 'password' })
      expect(has(dir, 'db-key.bin.new')).toBe(false)
    })

    it('a removal the process died in after its rekey is finished at the start', async () => {
      const { dir, rawKey, state, rekeyer } = installed()
      await setPassword(dir, rawKey, 'hunter22', rekeyer)
      const fresh = mintDatabaseKey(dir, keyring, 'db-key.bin.new')
      state.key = { rawKey: fresh }
      expect(await resolveDatabaseOpening(dir, keyring, rekeyer)).toEqual({
        kind: 'key',
        rawKey: fresh,
      })
      expect(passwordIsSet(dir)).toBe(false)
      expect(has(dir, 'db-key.bin.new')).toBe(false)
      expect(has(dir, 'db-key.bin')).toBe(true)
    })
  })
})
