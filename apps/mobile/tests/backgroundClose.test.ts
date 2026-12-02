import type { ClientClosed } from '@session/client'
import { emptyCounts, Pseudonyms, sweep } from '@session/logging'
import { describe, expect, it, vi } from 'vitest'

import {
  CLOSE_WAIT_MS,
  closeClientInBackground,
  closeWaitMs,
  SLOW_CLOSE_MS,
  type BackgroundCloseDeps,
} from '#src/backgroundClose'

const CLOSED: ClientClosed = {
  closed: true,
  waitedMs: 120,
  closeMs: 40,
  outboundBusy: false,
}

/** A promise and the means to settle it, for a close or reopen the test finishes by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

/** `initial` is the state the app is in when the close is attached, which it is told at once. */
function harness(initial = 'active') {
  let listener: (state: string) => void = () => {}
  const log = vi.fn<BackgroundCloseDeps['log']>()
  const deps = {
    client: {
      closeClient: vi.fn<BackgroundCloseDeps['client']['closeClient']>(() =>
        Promise.resolve(CLOSED),
      ),
      reopenClient: vi.fn<BackgroundCloseDeps['client']['reopenClient']>(() => Promise.resolve()),
    },
    onAppStateChange: (l: (state: string) => void) => {
      listener = l
      l(initial)
    },
    onReopened: vi.fn(),
    task: {
      begin: vi.fn(),
      end: vi.fn(),
      // What an iPhone X has left just after leaving the screen.
      remainingMs: vi.fn<() => Promise<number | null>>(() => Promise.resolve(26_000)),
    },
    log,
    flushLog: vi.fn(() => Promise.resolve()),
  }
  closeClientInBackground(deps)
  return { deps, log, to: (state: string) => listener(state) }
}

/** Lets every queued continuation run. */
const drain = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('closing the database in the background', () => {
  it('closes under the background task, writes the log out, then ends the task', async () => {
    const { deps, log, to } = harness()
    to('background')
    expect(deps.task.begin).toHaveBeenCalledTimes(1)
    await drain()

    expect(deps.client.closeClient).toHaveBeenCalledWith(CLOSE_WAIT_MS)
    expect(log).toHaveBeenCalledWith('info', expect.stringContaining('closed after waiting 120 ms'))
    expect(deps.flushLog).toHaveBeenCalledTimes(1)
    expect(deps.task.end).toHaveBeenCalledTimes(1)
    expect(deps.flushLog.mock.invocationCallOrder[0]).toBeLessThan(
      deps.task.end.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('sizes the close to the background time left when it starts', async () => {
    const { deps, to } = harness()
    // As after a reply from a notification took most of it.
    deps.task.remainingMs.mockResolvedValueOnce(9_000)
    to('background')
    await drain()
    expect(deps.client.closeClient).toHaveBeenCalledWith(0)
  })

  it('closes with the usual timings when the time left cannot be read', async () => {
    const { deps, to } = harness()
    deps.task.remainingMs.mockRejectedValueOnce(new Error('no module'))
    to('background')
    await drain()
    expect(deps.client.closeClient).toHaveBeenCalledWith(CLOSE_WAIT_MS)
  })

  it('logs a send the close cut off at error level', async () => {
    const { deps, log, to } = harness()
    deps.client.closeClient.mockResolvedValueOnce({ ...CLOSED, outboundBusy: true })
    to('background')
    await drain()
    expect(log).toHaveBeenCalledWith('error', expect.stringContaining('show as interrupted'))
  })

  it('logs a slow destroy at error level, and a quick one as information', async () => {
    const slow = harness()
    slow.deps.client.closeClient.mockResolvedValueOnce({ ...CLOSED, closeMs: SLOW_CLOSE_MS + 1 })
    slow.to('background')
    await drain()
    expect(slow.log).toHaveBeenCalledWith('error', expect.stringContaining('destroying took over'))

    const quick = harness()
    quick.deps.client.closeClient.mockResolvedValueOnce({ ...CLOSED, closeMs: SLOW_CLOSE_MS })
    quick.to('background')
    await drain()
    expect(quick.log).toHaveBeenCalledWith('info', expect.stringContaining('closed after waiting'))
  })

  it('writes every outcome as it is, rather than as a redacted run of words', async () => {
    const outcomes: ClientClosed[] = [
      CLOSED,
      { ...CLOSED, closed: false },
      { ...CLOSED, outboundBusy: true },
      { ...CLOSED, outboundBusy: true, closeMs: SLOW_CLOSE_MS + 1 },
    ]
    for (const outcome of outcomes) {
      const { deps, log, to } = harness()
      deps.client.closeClient.mockResolvedValueOnce(outcome)
      to('background')
      await drain()
      const message = log.mock.calls[0]?.[1] ?? ''
      expect(sweep(message, new Pseudonyms(new Uint8Array(16)), emptyCounts())).toBe(message)
    }
  })

  it('reopens on return without waiting for a close that is still waiting', async () => {
    const { deps, to } = harness()
    const close = deferred<ClientClosed>()
    deps.client.closeClient.mockReturnValueOnce(close.promise)
    to('background')
    await drain()

    to('active')
    // Sent while the close is outstanding: it is what cancels the close.
    expect(deps.client.reopenClient).toHaveBeenCalledTimes(1)
    expect(deps.task.end).not.toHaveBeenCalled()

    close.resolve({ ...CLOSED, closed: false })
    await drain()
    expect(deps.task.end).toHaveBeenCalledTimes(1)
  })

  it('neither closes nor reopens for a return before the close began', async () => {
    const { deps, to } = harness()
    to('background')
    to('active')
    await drain()
    expect(deps.client.closeClient).not.toHaveBeenCalled()
    expect(deps.client.reopenClient).not.toHaveBeenCalled()
    expect(deps.task.end).toHaveBeenCalledTimes(1)
  })

  it('does not close after a return that came while the time left was being read', async () => {
    const { deps, to } = harness()
    const left = deferred<number | null>()
    deps.task.remainingMs.mockReturnValueOnce(left.promise)
    to('background')
    await drain()

    to('active')
    left.resolve(26_000)
    await drain()
    expect(deps.client.closeClient).not.toHaveBeenCalled()
    expect(deps.task.end).toHaveBeenCalledTimes(1)
  })

  it('starts the next close only once the last close and the reopen have settled', async () => {
    const { deps, to } = harness()
    const first = deferred<ClientClosed>()
    const reopen = deferred<undefined>()
    deps.client.closeClient.mockReturnValueOnce(first.promise)
    deps.client.reopenClient.mockReturnValueOnce(reopen.promise)

    to('background')
    await drain()
    to('active')
    to('background')
    await drain()
    // Still one: the first close and the reopen are both outstanding.
    expect(deps.client.closeClient).toHaveBeenCalledTimes(1)

    first.resolve(CLOSED)
    await drain()
    expect(deps.client.closeClient).toHaveBeenCalledTimes(1)
    reopen.resolve(undefined)
    await drain()
    expect(deps.client.closeClient).toHaveBeenCalledTimes(2)

    // One grace across both: the first close finishing did not end the second's.
    expect(deps.task.begin).toHaveBeenCalledTimes(1)
    expect(deps.task.end).toHaveBeenCalledTimes(1)
  })

  it('ignores the states between and a repeated background', async () => {
    const { deps, to } = harness()
    to('inactive')
    to('background')
    to('background')
    await drain()
    expect(deps.client.closeClient).toHaveBeenCalledTimes(1)
    expect(deps.task.begin).toHaveBeenCalledTimes(1)
  })

  it('logs a close the bridge refused, and still ends the task', async () => {
    const { deps, log, to } = harness()
    deps.client.closeClient.mockRejectedValueOnce(new Error('closeClient: refused'))
    to('background')
    await drain()
    expect(log).toHaveBeenCalledWith('error', 'close failed: closeClient: refused')
    expect(deps.task.end).toHaveBeenCalledTimes(1)
  })

  it('closes for an app that left the screen before it was attached', async () => {
    const { deps } = harness('background')
    await drain()
    expect(deps.client.closeClient).toHaveBeenCalledTimes(1)
  })

  it('reads again after a reopen, and not after one that failed', async () => {
    const { deps, to } = harness()
    to('background')
    await drain()
    to('active')
    await drain()
    expect(deps.onReopened).toHaveBeenCalledTimes(1)

    deps.client.reopenClient.mockRejectedValueOnce(new Error('no database'))
    to('background')
    await drain()
    to('active')
    await drain()
    expect(deps.onReopened).toHaveBeenCalledTimes(1)
  })
})

describe('closeWaitMs', () => {
  it.each([
    // No limit yet, or room for the whole wait.
    [null, CLOSE_WAIT_MS],
    [26_000, CLOSE_WAIT_MS],
    // Less left: the wait leaves the rest to destroy the Client and end the task.
    [18_000, 8_000],
    // Nothing to spare: no wait at all.
    [9_000, 0],
  ])('with %s ms left, waits %s ms', (left, waitMs) => {
    expect(closeWaitMs(left)).toBe(waitMs)
  })
})
