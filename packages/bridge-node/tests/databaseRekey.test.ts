import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Frame, Response } from '@session/bridge-types'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createNodeBridgeTransport,
  databaseOpensWith,
  rekeyDatabase,
  WRONG_DATABASE_KEY,
} from '#src/index'

/**
 * Changing a database's key, as setting, changing and removing the desktop app password do: each
 * round trip opened through the bridge after, as the app does.
 *
 * Skipped when the addon has not been built, as the per-PR job does not build it.
 */
const addon = join(import.meta.dirname, '../build/Release/session_bridge_node.node')
const describeAddon = existsSync(addon) ? describe : describe.skip

const RAW = { rawKey: new Uint8Array(32).fill(7) }
const NEW_RAW = { rawKey: new Uint8Array(32).fill(8) }
const PASSWORD = { password: 'correct horse battery staple' }
const NEW_PASSWORD = { password: 'tr0ub4dor&3' }

type Key = typeof RAW | typeof PASSWORD

/** The first 16 bytes, where SQLite3MC keeps the salt a password is hashed under. */
function salt(path: string): string {
  return readFileSync(path).subarray(0, 16).toString('hex')
}

/** Opens the database with `key`, asks for the account, and closes it: the response. */
async function openWith(dir: string, dbPath: string, key: Key): Promise<Response> {
  const transport = createNodeBridgeTransport({
    dbPath,
    cacheDir: join(dir, 'cache'),
    ...('rawKey' in key ? { rawKey: key.rawKey } : { password: key.password }),
    deferAccount: false,
  })
  try {
    const answered = new Promise<Frame>((resolve) => {
      transport.setSink((frame) => {
        if (frame.type === 'response' && frame.response.id === 1) resolve(frame)
      })
    })
    transport.send({ id: 1, command: { type: 'getAccountInfo' } })
    const frame = await answered
    if (frame.type !== 'response') throw new Error('no response frame')
    return frame.response
  } finally {
    transport.close()
  }
}

/** The account a database holds, or the error opening it with `key` gave. */
async function accountIn(dir: string, dbPath: string, key: Key): Promise<string> {
  const response = await openWith(dir, dbPath, key)
  return response.error === undefined ? JSON.stringify(response.result) : `error: ${response.error}`
}

describeAddon('rekeyDatabase', () => {
  let dir: string

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'session-rekey-'))
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('takes a database from its key to a password, to another, and back to a new key', async () => {
    const path = join(dir, 'round-trip.db')
    const account = await accountIn(dir, path, RAW)
    expect(account).not.toMatch(/^error/)
    const made = salt(path)

    await rekeyDatabase(path, RAW, PASSWORD)
    expect(await accountIn(dir, path, PASSWORD)).toBe(account)
    expect(await accountIn(dir, path, RAW)).toMatch(/^error/)

    await rekeyDatabase(path, PASSWORD, NEW_PASSWORD)
    expect(await accountIn(dir, path, NEW_PASSWORD)).toBe(account)
    expect(await accountIn(dir, path, PASSWORD)).toMatch(/^error/)

    await rekeyDatabase(path, NEW_PASSWORD, NEW_RAW)
    expect(await accountIn(dir, path, NEW_RAW)).toBe(account)
    // A key copied before the password was set opens nothing once it is removed again.
    expect(await accountIn(dir, path, RAW)).toMatch(/^error/)
    expect(await accountIn(dir, path, NEW_PASSWORD)).toMatch(/^error/)

    // A password is hashed under this, so a rekey that moved it would lock the database for good.
    expect(salt(path)).toBe(made)
  })

  it('refuses a key that does not open the database, and changes nothing', async () => {
    const path = join(dir, 'wrong.db')
    const account = await accountIn(dir, path, RAW)
    await rekeyDatabase(path, RAW, PASSWORD)

    await expect(rekeyDatabase(path, NEW_PASSWORD, NEW_RAW)).rejects.toMatchObject({
      code: WRONG_DATABASE_KEY,
    })
    await expect(rekeyDatabase(path, RAW, NEW_RAW)).rejects.toMatchObject({
      code: WRONG_DATABASE_KEY,
    })
    expect(await accountIn(dir, path, PASSWORD)).toBe(account)
  })

  it('says which key opens a database, without creating one', async () => {
    const path = join(dir, 'probe.db')
    expect(await databaseOpensWith(path, RAW)).toBe(false)
    expect(existsSync(path)).toBe(false)

    await accountIn(dir, path, RAW)
    await rekeyDatabase(path, RAW, PASSWORD)
    expect(await databaseOpensWith(path, PASSWORD)).toBe(true)
    expect(await databaseOpensWith(path, RAW)).toBe(false)
    expect(await databaseOpensWith(path, NEW_PASSWORD)).toBe(false)
  })

  it('creates no database where there is none', async () => {
    const path = join(dir, 'absent.db')
    await expect(rekeyDatabase(path, RAW, PASSWORD)).rejects.toMatchObject({
      code: WRONG_DATABASE_KEY,
    })
    expect(existsSync(path)).toBe(false)
  })

  it('refuses a password on a database with its header in plaintext', async () => {
    const path = join(dir, 'plaintext-header.db')
    const transport = createNodeBridgeTransport({
      dbPath: path,
      cacheDir: join(dir, 'cache'),
      rawKey: RAW.rawKey,
      deferAccount: false,
      plaintextHeaderWhenNew: true,
    })
    transport.close()
    await expect(rekeyDatabase(path, RAW, PASSWORD)).rejects.toThrow(/plaintext/)
    // A new raw key keeps the plaintext header, as iOS's shared container needs.
    await rekeyDatabase(path, RAW, NEW_RAW)
    expect(await accountIn(dir, path, NEW_RAW)).not.toMatch(/^error/)
  })
})
