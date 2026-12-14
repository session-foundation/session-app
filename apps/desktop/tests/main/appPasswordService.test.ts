import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import type { DatabaseKey, DatabaseRekeyer } from '#src/main/appPassword'
import { appPasswordService, keyStorage, type KeyStorageProbe } from '#src/main/appPasswordService'
import type { Bridge } from '#src/main/bridge'
import { mintDatabaseKey } from '#src/main/databaseKey'
import { lockableBridge } from '#src/main/lockableBridge'

const keyring: KeyStorageProbe = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`sealed:${text}`),
  decryptString: (sealed) => sealed.toString().slice('sealed:'.length),
}

const describeKey = (key: DatabaseKey) =>
  'password' in key ? `password:${key.password}` : `raw:${Buffer.from(key.rawKey).toString('hex')}`

/**
 * A database under one key, the bridges opened on it, and the service around them: each bridge
 * remembers the key it was opened with and whether it was closed.
 */
function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'app-password-service-'))
  const rawKey = mintDatabaseKey(dir, keyring)
  writeFileSync(join(dir, 'session.db'), 'pages')
  let under = describeKey({ rawKey })
  const rekeyer: DatabaseRekeyer = {
    rekey: (_path, from, to) => {
      if (describeKey(from) !== under) return Promise.reject(new Error('wrong key'))
      under = describeKey(to)
      return Promise.resolve()
    },
    opensWith: (_path, key) => Promise.resolve(describeKey(key) === under),
  }
  const opened: { key: string; closed: boolean }[] = []
  const open = (key: DatabaseKey): Promise<Bridge> => {
    if (describeKey(key) !== under) return Promise.reject(new Error('file is not a database'))
    const record = { key: describeKey(key), closed: false }
    opened.push(record)
    return Promise.resolve({
      send: () => undefined,
      setSink: () => undefined,
      close: () => {
        record.closed = true
      },
    } as unknown as Bridge)
  }
  const first = { key: describeKey({ rawKey }), closed: false }
  opened.push(first)
  const initial = {
    send: () => undefined,
    setSink: () => undefined,
    close: () => {
      first.closed = true
    },
  } as unknown as Bridge
  const bridge = lockableBridge(initial, () => Promise.reject(new Error('unused')))
  const service = appPasswordService({
    dir,
    bridge,
    open,
    rekeyer,
    sealer: keyring,
    platform: 'darwin',
  })
  return { dir, rawKey, service, bridge, opened, under: () => under }
}

describe('the app password service', () => {
  it('sets, changes and removes the password, reopening the database each time', async () => {
    const { service, opened, under } = setUp()
    expect(service.status()).toEqual({ set: false, keyStorage: 'keychain' })

    await service.set('hunter22')
    expect(under()).toBe('password:hunter22')
    expect(opened.at(-1)).toEqual({ key: 'password:hunter22', closed: false })
    expect(opened.slice(0, -1).every((bridge) => bridge.closed)).toBe(true)
    expect(service.status().set).toBe(true)

    expect(await service.change('hunter22', 'correct horse')).toBe(true)
    expect(opened.at(-1)).toEqual({ key: 'password:correct horse', closed: false })

    expect(await service.remove('correct horse')).toBe(true)
    expect(under()).toMatch(/^raw:/)
    expect(opened.at(-1)?.key).toBe(under())
    expect(service.status().set).toBe(false)
  })

  it('closes nothing for a password that is not the one set', async () => {
    const { service, opened } = setUp()
    await service.set('hunter22')
    const before = opened.length
    expect(await service.change('wrong', 'next')).toBe(false)
    expect(await service.remove('wrong')).toBe(false)
    expect(opened).toHaveLength(before)
    expect(opened.at(-1)?.closed).toBe(false)
  })

  it('checks a password without closing or rekeying anything', async () => {
    const { service, opened, under } = setUp()
    await service.set('hunter22')
    const before = opened.length
    expect(await service.check('hunter22')).toBe(true)
    expect(await service.check('wrong')).toBe(false)
    expect(opened).toHaveLength(before)
    expect(opened.at(-1)?.closed).toBe(false)
    expect(under()).toBe('password:hunter22')
  })

  it('unlocks a locked database only with its password', async () => {
    const locked = setUp()
    await locked.service.set('hunter22')
    // A fresh start on the same directory, locked.
    const opened: string[] = []
    const bridge = lockableBridge(null, () => Promise.reject(new Error('unused')))
    const service = appPasswordService({
      dir: locked.dir,
      bridge,
      open: (key) => {
        opened.push(describeKey(key))
        return Promise.resolve({ send: () => undefined, setSink: () => undefined } as never)
      },
      rekeyer: {
        rekey: () => Promise.reject(new Error('unused')),
        opensWith: (_path, key) => Promise.resolve(describeKey(key) === locked.under()),
      },
      sealer: keyring,
      platform: 'linux',
    })
    expect(await service.unlock('wrong')).toBe(false)
    expect(bridge.isLocked()).toBe(true)
    expect(await service.unlock('hunter22')).toBe(true)
    expect(bridge.isLocked()).toBe(false)
    expect(opened).toEqual(['password:hunter22'])
  })
})

describe('how the key is kept without a password', () => {
  const probe = (available: boolean, backend?: string): KeyStorageProbe => ({
    ...keyring,
    isEncryptionAvailable: () => available,
    ...(backend === undefined ? {} : { getSelectedStorageBackend: () => backend }),
  })

  it('is told apart by platform and keyring', () => {
    expect(keyStorage(probe(true), 'darwin')).toBe('keychain')
    expect(keyStorage(probe(true), 'win32')).toBe('filesOnly')
    expect(keyStorage(probe(true, 'gnome_libsecret'), 'linux')).toBe('filesOnly')
    expect(keyStorage(probe(true, 'basic_text'), 'linux')).toBe('unsealed')
    expect(keyStorage(probe(false), 'linux')).toBe('unsealed')
  })
})
