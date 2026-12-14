import { DATABASE_LOCKED, type Frame, type Request, type Response } from '@session/client'

import type { Bridge } from './bridgeType'

const LOCKED = 'the database is locked until its password is typed'

/** What a swap leaves in place: a bridge, or none while the database waits for its password. */
interface Swapped<T> {
  bridge: Bridge | null
  result: T
}

/**
 * The bridge every window holds, around one main can take away and put back: closed for a rekey
 * and opened again on the new key, or not opened at all until the person types the password.
 *
 * A wrapper rather than a swap of the bridge itself, as `keylessBridge` is: the media scheme and
 * every window's channel hold the object they were given, and this is it.
 */
export interface LockableBridge extends Bridge {
  isLocked(): boolean
  /**
   * Runs `run` with every request held, then puts what it returns in place and sends what was
   * held to it. `run` is given the bridge in place, to close before it rekeys the database.
   */
  swap<T>(run: (current: Bridge | null) => Promise<Swapped<T>>): Promise<T>
}

/**
 * `initial`, or none where the database waits for its password. While there is none, every
 * request is refused with `DATABASE_LOCKED`, so the store lands on the unlock screen -- **except a
 * discard**, which only the unlock screen's confirmed Clear Device sends: `clear` deletes the
 * database with its password and opens a bridge on a new one, and the store starts again on
 * onboarding.
 */
export function lockableBridge(
  initial: Bridge | null,
  clear: () => Promise<Bridge>,
): LockableBridge {
  let inner = initial
  let sink: ((frame: Frame) => void) | null = null
  let swapping: Promise<unknown> | null = null
  const held: Request[] = []

  function answer(response: Response): void {
    // On a later turn, as a real bridge answers: a caller registers its pending entry before the
    // reply can arrive.
    void Promise.resolve().then(() => {
      sink?.({ type: 'response', response })
    })
  }

  async function swap<T>(run: (current: Bridge | null) => Promise<Swapped<T>>): Promise<T> {
    // One at a time: a second would rekey a database the first has closed.
    while (swapping !== null) await swapping.catch(() => undefined)
    const running = run(inner)
    swapping = running
    try {
      const { bridge, result } = await running
      inner = bridge
      if (bridge !== null && sink !== null) bridge.setSink(sink)
      return result
    } finally {
      swapping = null
      for (const request of held.splice(0, held.length)) send(request)
    }
  }

  function send(request: Request): void {
    if (swapping !== null) held.push(request)
    else if (inner !== null) inner.send(request)
    else if (request.command.type === 'discardAccount') {
      // Then the discard itself, to the bridge just opened, which answers it: nothing to remove
      // on a new database, and on the fake, whose world outlives a clear, the account.
      swap(async () => ({ bridge: await clear(), result: undefined })).then(
        () => {
          send(request)
        },
        (error: unknown) => {
          answer({ id: request.id, error: error instanceof Error ? error.message : String(error) })
        },
      )
    } else answer({ id: request.id, error: LOCKED, code: DATABASE_LOCKED })
  }

  /** The bridge in place once any swap is done, for what does not go over the channel. */
  async function settled(): Promise<Bridge> {
    while (swapping !== null) await swapping.catch(() => undefined)
    if (inner === null) throw new Error(LOCKED)
    return inner
  }

  return {
    isLocked: () => inner === null,
    swap,
    send,
    setSink(onFrame) {
      sink = onFrame
      inner?.setSink(onFrame)
    },
    close() {
      sink = null
      inner?.close()
      inner = null
    },
    fetchMedia: async (ref) => (await settled()).fetchMedia(ref),
    fetchThumbhash: async (ref) => (await settled()).fetchThumbhash(ref),
    fetchThumbnail: async (ref) => (await settled()).fetchThumbnail(ref),
    fetchRendition: async (ref) => (await settled()).fetchRendition(ref),
    fetchStagedThumbnail: async (path) => (await settled()).fetchStagedThumbnail(path),
    planDecode: (bytes) => {
      if (inner === null) throw new Error(LOCKED)
      return inner.planDecode(bytes)
    },
  }
}
