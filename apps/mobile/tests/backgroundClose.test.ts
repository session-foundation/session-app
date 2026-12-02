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

function harness(initialState = 'active') {
  let listener: (state: string) => void = () => {}
  const log = vi.fn<BackgroundCloseDeps['log']>()
  const deps = {
    client: {
      closeClient: vi.fn<BackgroundCloseDeps['client']['closeClient']>(() =>
        Promise.resolve(CLOSED),
      ),
      reopenClient: vi.fn<BackgroundCloseDeps['client']['reopenClient']>(() => Promise.resolve()),
      setReceiving: vi.fn<BackgroundCloseDeps['client']['setReceiving']>(() => Promise.resolve()),
    },
    onAppStateChange: (l: (state: string) => void) => {
      listener = l
    },
    initialState,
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
  const { whileOpen, onceInFront } = closeClientInBackground(deps)
  return { deps, log, whileOpen, onceInFront, to: (state: string) => listener(state) }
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

  it('stops receiving as the app leaves the screen, before the close, and restarts it on return', async () => {
    const { deps, to } = harness()
    to('background')
    expect(deps.client.setReceiving).toHaveBeenCalledWith(false)
    expect(deps.client.setReceiving.mock.invocationCallOrder[0]).toBeLessThan(
      deps.client.closeClient.mock.invocationCallOrder[0] ?? Infinity,
    )
    await drain()
    to('active')
    await drain()
    expect(deps.client.reopenClient).toHaveBeenCalledTimes(1)
    expect(deps.client.setReceiving).toHaveBeenLastCalledWith(true)
    expect(deps.client.setReceiving.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      deps.client.reopenClient.mock.invocationCallOrder[0] ?? Infinity,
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

  it('closes for an app that left the screen before it was attached', async () => {
    const { deps } = harness('background')
    expect(deps.client.setReceiving).toHaveBeenCalledWith(false)
    await drain()
    expect(deps.client.closeClient).toHaveBeenCalledTimes(1)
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

  describe('work in the background, such as a notification action', () => {
    it('opens the closed database for the work, then closes it again under the task', async () => {
      const { deps, whileOpen, to } = harness()
      to('background')
      await drain()
      expect(deps.task.end).toHaveBeenCalledTimes(1)

      const run = vi.fn(() => {
        expect(deps.client.reopenClient).toHaveBeenCalledTimes(1)
        return Promise.resolve('sent')
      })
      await expect(whileOpen(run)).resolves.toBe('sent')
      await drain()

      expect(run).toHaveBeenCalledTimes(1)
      expect(deps.client.closeClient).toHaveBeenCalledTimes(2)
      expect(deps.client.closeClient.mock.invocationCallOrder[1]).toBeGreaterThan(
        run.mock.invocationCallOrder[0] ?? Infinity,
      )
      // Receiving stays stopped: the app is still off the screen.
      expect(deps.client.setReceiving).not.toHaveBeenCalledWith(true)
      expect(deps.task.begin).toHaveBeenCalledTimes(2)
      expect(deps.task.end).toHaveBeenCalledTimes(2)
    })

    it('cancels a close still waiting, and closes once the work is over', async () => {
      const { deps, whileOpen, to } = harness()
      const close = deferred<ClientClosed>()
      deps.client.closeClient.mockReturnValueOnce(close.promise)
      to('background')
      await drain()

      const work = whileOpen(() => Promise.resolve())
      expect(deps.client.reopenClient).toHaveBeenCalledTimes(1)
      close.resolve({ ...CLOSED, closed: false })
      await work
      await drain()
      expect(deps.client.closeClient).toHaveBeenCalledTimes(2)
      expect(deps.task.end).toHaveBeenCalledTimes(1)
    })

    it('holds back a close the app leaves for until the work is over', async () => {
      const { deps, whileOpen, to } = harness()
      const done = deferred<undefined>()
      const work = whileOpen(() => done.promise)
      to('background')
      await drain()
      expect(deps.client.closeClient).not.toHaveBeenCalled()

      done.resolve(undefined)
      await work
      await drain()
      expect(deps.client.closeClient).toHaveBeenCalledTimes(1)
      expect(deps.task.end).toHaveBeenCalledTimes(1)
    })

    it('neither reopens nor closes for work while the app is on the screen', async () => {
      const { deps, whileOpen } = harness()
      await whileOpen(() => Promise.resolve())
      await drain()
      expect(deps.client.reopenClient).not.toHaveBeenCalled()
      expect(deps.client.closeClient).not.toHaveBeenCalled()
    })

    it('closes after work the app was launched in the background for', async () => {
      const { deps, whileOpen, to } = harness('background')
      await whileOpen(() => Promise.resolve())
      await drain()
      expect(deps.client.reopenClient).not.toHaveBeenCalled()
      expect(deps.client.closeClient).toHaveBeenCalledTimes(1)

      to('active')
      await drain()
      expect(deps.client.reopenClient).toHaveBeenCalledTimes(1)
      expect(deps.client.setReceiving).toHaveBeenLastCalledWith(true)
    })

    it('does not close under work that arrives while the time left is being read', async () => {
      // As a notification's action that launched the app: the close starts at the attach, and
      // the action arrives while it waits for the time left.
      const { deps, whileOpen } = harness('background')
      const left = deferred<number | null>()
      deps.task.remainingMs.mockReturnValueOnce(left.promise)
      await drain()

      const run = vi.fn(() => Promise.resolve())
      const work = whileOpen(run)
      left.resolve(26_000)
      await work
      await drain()
      const closes = deps.client.closeClient.mock.invocationCallOrder
      expect(closes).toHaveLength(1)
      expect(closes[0]).toBeGreaterThan(run.mock.invocationCallOrder[0] ?? Infinity)
    })

    it('runs the work even when the reopen failed, and logs it', async () => {
      const { deps, log, whileOpen, to } = harness()
      to('background')
      await drain()
      deps.client.reopenClient.mockRejectedValueOnce(new Error('reopenClient: refused'))
      const run = vi.fn(() => Promise.resolve(false))
      await expect(whileOpen(run)).resolves.toBe(false)
      expect(log).toHaveBeenCalledWith('error', 'reopen for work failed: reopenClient: refused')
    })
  })

  describe('work that brings the app to the front, such as a notification tap', () => {
    it('waits for the app to come to the front with its database open, and closes nothing after', async () => {
      const { deps, onceInFront, to } = harness()
      to('background')
      await drain()
      const reopen = deferred<undefined>()
      deps.client.reopenClient.mockReturnValueOnce(reopen.promise)

      const run = vi.fn(() => Promise.resolve())
      const tapped = onceInFront(run)
      await drain()
      // iOS hands the tap over before it says the app is in front.
      expect(run).not.toHaveBeenCalled()
      expect(deps.client.reopenClient).not.toHaveBeenCalled()

      to('active')
      await drain()
      expect(run).not.toHaveBeenCalled()
      reopen.resolve(undefined)
      await tapped
      await drain()
      expect(run).toHaveBeenCalledTimes(1)
      expect(deps.client.closeClient).toHaveBeenCalledTimes(1)
    })

    it('runs once a reopen already under way has settled when the app is in front', async () => {
      const { deps, onceInFront, to } = harness()
      to('background')
      await drain()
      const reopen = deferred<undefined>()
      deps.client.reopenClient.mockReturnValueOnce(reopen.promise)
      to('active')

      const run = vi.fn(() => Promise.resolve())
      const tapped = onceInFront(run)
      await drain()
      expect(run).not.toHaveBeenCalled()
      reopen.resolve(undefined)
      await tapped
      expect(run).toHaveBeenCalledTimes(1)
    })

    it('runs at once in an app on the screen', async () => {
      const { deps, onceInFront } = harness()
      const run = vi.fn(() => Promise.resolve('led'))
      await expect(onceInFront(run)).resolves.toBe('led')
      expect(deps.client.reopenClient).not.toHaveBeenCalled()
    })

    it('runs at once in an app under Notification Centre, which is inactive and still open', async () => {
      const { deps, onceInFront, to } = harness()
      to('inactive')
      const run = vi.fn(() => Promise.resolve('led'))
      await expect(onceInFront(run)).resolves.toBe('led')
      expect(deps.client.reopenClient).not.toHaveBeenCalled()
    })

    it('runs on a return before the close began, which reopens nothing', async () => {
      const { deps, onceInFront, to } = harness()
      to('background')
      const run = vi.fn(() => Promise.resolve())
      const stored = onceInFront(run)
      expect(run).not.toHaveBeenCalled()
      to('active')
      await stored
      expect(run).toHaveBeenCalledTimes(1)
      expect(deps.client.reopenClient).not.toHaveBeenCalled()
    })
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
