import { DATABASE_LOCKED, type Frame, type Request } from '@session/client'
import { describe, expect, it } from 'vitest'

import type { Bridge } from '#src/main/bridge'
import { lockableBridge } from '#src/main/lockableBridge'

/** A bridge that records what it is sent and answers every request with its own name. */
function recording(name: string) {
  const sent: Request[] = []
  let sink: ((frame: Frame) => void) | null = null
  let closed = false
  const bridge: Bridge = {
    send(request) {
      sent.push(request)
      sink?.({ type: 'response', response: { id: request.id, result: { type: 'empty' } } })
    },
    setSink(onFrame) {
      sink = onFrame
    },
    close() {
      closed = true
    },
    fetchMedia: () => Promise.resolve({ contentType: name, bytes: new Uint8Array() }),
    fetchThumbhash: () => Promise.reject(new Error('unused')),
    fetchThumbnail: () => Promise.reject(new Error('unused')),
    fetchRendition: () => Promise.reject(new Error('unused')),
    fetchStagedThumbnail: () => Promise.reject(new Error('unused')),
    planDecode: () => {
      throw new Error('unused')
    },
  }
  return { bridge, sent, isClosed: () => closed }
}

const request = (id: number, type = 'getAccountInfo'): Request =>
  ({ id, command: { type } }) as unknown as Request

/** Every response frame the windows would see, by id. */
function listen(bridge: Bridge) {
  const responses = new Map<number, Frame>()
  bridge.setSink((frame) => {
    if (frame.type === 'response') responses.set(frame.response.id, frame)
  })
  return responses
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the lockable bridge', () => {
  it('passes everything to the bridge in place', async () => {
    const real = recording('real')
    const bridge = lockableBridge(real.bridge, () => Promise.reject(new Error('unused')))
    listen(bridge)
    bridge.send(request(1))
    expect(real.sent).toHaveLength(1)
    expect((await bridge.fetchMedia({ messageId: 1, index: 0 })).contentType).toBe('real')
  })

  it('refuses requests with the locked code while the password is waited for', async () => {
    const bridge = lockableBridge(null, () => Promise.reject(new Error('unused')))
    const responses = listen(bridge)
    expect(bridge.isLocked()).toBe(true)
    bridge.send(request(1))
    await tick()
    expect(responses.get(1)).toMatchObject({ response: { id: 1, code: DATABASE_LOCKED } })
    await expect(bridge.fetchMedia({ messageId: 1, index: 0 })).rejects.toThrow(/locked/)
  })

  it('holds what is sent during a swap, and sends it to the bridge put in place', async () => {
    const old = recording('old')
    const next = recording('next')
    const bridge = lockableBridge(old.bridge, () => Promise.reject(new Error('unused')))
    const responses = listen(bridge)

    let finish: () => void = () => undefined
    const swapped = bridge.swap(async (current) => {
      current?.close()
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      return { bridge: next.bridge, result: 'done' }
    })
    bridge.send(request(1))
    const media = bridge.fetchMedia({ messageId: 1, index: 0 })
    await tick()
    expect(old.isClosed()).toBe(true)
    expect(old.sent).toHaveLength(0)
    expect(next.sent).toHaveLength(0)

    finish()
    expect(await swapped).toBe('done')
    expect(next.sent.map((sent) => sent.id)).toEqual([1])
    expect(responses.has(1)).toBe(true)
    expect((await media).contentType).toBe('next')
  })

  it('opens again on a Clear from the unlock screen, and on nothing else', async () => {
    const fresh = recording('fresh')
    let cleared = 0
    const bridge = lockableBridge(null, () => {
      cleared++
      return Promise.resolve(fresh.bridge)
    })
    const responses = listen(bridge)
    bridge.send(request(1, 'discardAccount'))
    await tick()
    await tick()
    expect(cleared).toBe(1)
    // Answered by the bridge opened on the new database, which was sent the discard too.
    expect(responses.get(1)).toMatchObject({ response: { id: 1, result: { type: 'empty' } } })
    expect(bridge.isLocked()).toBe(false)
    bridge.send(request(2))
    expect(fresh.sent.map((sent) => sent.id)).toEqual([1, 2])
  })
})
