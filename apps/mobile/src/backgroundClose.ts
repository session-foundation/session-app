import type { ClientClosed, SessionClient } from '@session/client'

/**
 * How long a close waits for outbound work to end before it lets the Client go anyway. A send
 * still going then shows as interrupted, and is retried by hand.
 */
export const CLOSE_WAIT_MS = 10_000

/**
 * What a close keeps back of the background time left when it waits for outbound work: for
 * destroying the Client, writing the log out and ending the task, since iOS kills an app that still
 * holds one when the time runs out. iOS gives about 26 s from leaving the screen (measured on an
 * iPhone X); destroying the Client takes tens of milliseconds there.
 */
const CLOSE_RESERVE_MS = 10_000

/**
 * A destroy slower than this is logged as an error: nothing in libsession should run that long,
 * and one that outlasts the background time gets the app killed.
 */
export const SLOW_CLOSE_MS = 2_000

/**
 * How long the close waits for outbound work with `remainingMs` of the background time left:
 * `CLOSE_WAIT_MS` when there is room, shorter when there is not, as after a reply from a
 * notification has used most of it. Null left means iOS sets no limit yet.
 *
 * Nothing interrupts the destroy that follows: a statement still running then is a bug to find,
 * and iOS's report of the kill is how it is found.
 */
export function closeWaitMs(remainingMs: number | null): number {
  if (remainingMs === null) return CLOSE_WAIT_MS
  return Math.max(0, Math.min(CLOSE_WAIT_MS, remainingMs - CLOSE_RESERVE_MS))
}

export interface BackgroundCloseDeps {
  client: Pick<SessionClient, 'closeClient' | 'reopenClient' | 'setReceiving'>
  /** Calls back with each change of the app's state: `background`, `active`, and the others. */
  onAppStateChange: (listener: (state: string) => void) => void
  /**
   * The app's state when this is attached, taken as its first change: an app that left the screen
   * before then sends no change until it comes back. `background` too when iOS launched it to
   * carry out a notification's action, which then runs before the close, as any work does.
   */
  initialState: string
  /**
   * After a reopen, whether it built the Client again or cancelled a close still waiting: whatever
   * a rebuilt Client missed is read again, which costs a read when nothing was missed.
   */
  onReopened: () => void
  /**
   * The OS's grace to finish in once the app has left the screen, as `backgroundTask` keeps it,
   * and how much of it is left in milliseconds: null while the OS sets no limit.
   */
  task: { begin: () => void; end: () => void; remainingMs: () => Promise<number | null> }
  log: (level: 'info' | 'warn' | 'error' | 'critical', message: string) => void
  /** Writes the log out: the process is suspended the moment the task ends. */
  flushLog: () => Promise<void>
}

/**
 * The close's outcome as one log line: error level where a send was cut off, or where destroying
 * the Client took longer than `SLOW_CLOSE_MS`.
 *
 * **No thirteen plain words in a row.** Before a line reaches the log file, the sweep replaces any
 * run of 13 or more plain words with `<13 words>`, because that is the shape of a recovery phrase
 * (`WORD_RUN` in `packages/logging/src/sweep.ts`). A long English sentence would be redacted the
 * same way, so each message here keeps a number or a colon close enough to break the run.
 */
function report(result: ClientClosed): { level: 'info' | 'error'; message: string } {
  if (!result.closed)
    return { level: 'info', message: `close cancelled after ${String(result.waitedMs)} ms` }
  const timing =
    `closed after waiting ${String(result.waitedMs)} ms for outbound work, ` +
    `in ${String(result.closeMs)} ms`
  const wrong = [
    ...(result.outboundBusy ? ['a send still in flight will show as interrupted'] : []),
    ...(result.closeMs > SLOW_CLOSE_MS
      ? [`destroying took over ${String(SLOW_CLOSE_MS)} ms, which libsession never should`]
      : []),
  ]
  if (wrong.length === 0) return { level: 'info', message: timing }
  return { level: 'error', message: `${timing}: ${wrong.join('; ')}` }
}

/**
 * Runs some work with the database open: iOS can wake an app whose database is closed to carry out
 * a notification's action.
 */
export type WhileOpen = <T>(run: () => Promise<T>) => Promise<T>

/** What `closeClientInBackground` gives the work that needs the database open. */
export interface OpenHolds {
  /** Work in the background, a notification's action: closes the database again after. */
  whileOpen: WhileOpen
  /**
   * Work that brings the app to the front, a notification's tap: run once the app is there with
   * its database open, and never followed by a close of its own.
   */
  onceInFront: WhileOpen
}

/**
 * Closes the database when the app leaves the screen and opens it again when the app comes back.
 *
 * **iOS only** (`clientLifecycle.ios.ts`). The database is in the app group, so the notification
 * extension can open it, and iOS kills an app suspended while holding a lock on a file in a shared
 * container (0xdead10cc): any write in flight at that moment is enough. A closed database holds
 * none. Android has no such rule, and its push handling runs in the app's own process.
 *
 * **Receiving stops first**, the moment the app leaves the screen, so that what arrives meanwhile
 * is the notification extension's to receive and show; the close only finishes outbound work. It
 * restarts when the app comes back, whether the close was cancelled or the Client built again.
 *
 * One close at a time: one that a return to the app cancelled still has to settle before the next
 * begins, and the next is skipped if the app came back meanwhile.
 *
 * **Work in the background** goes through `whileOpen`: it opens the database again for the work,
 * under the background task, and closes it once the last such work is over if the app is still
 * off the screen. Receiving stays stopped meanwhile. A tap goes through `onceInFront` instead: iOS
 * hands the app a tap before it says the app is in front, and a close after the tap's work, the app
 * still seeming off the screen, closed the database under the screen the tap led to.
 */
export function closeClientInBackground(deps: BackgroundCloseDeps): OpenHolds {
  const { client, log } = deps
  let inBackground = false
  /** The close under way, or the last one, settled or not. */
  let closing: Promise<unknown> = Promise.resolve()
  /** The reopen under way, or the last one: a close after a quick return waits for it too. */
  let reopening: Promise<unknown> = Promise.resolve()
  let closeAsked = false
  /** Work running through `whileOpen`: no close starts until it is over. */
  let working = 0
  /** Work waiting for the app to come to the front: see `onceInFront`. */
  const waitingForFront: (() => void)[] = []

  // Counted, since a close the app came back from can still be settling as the next one begins,
  // and the first to finish must not end the grace the other is running in.
  let held = 0
  const hold = () => {
    if (held++ === 0) deps.task.begin()
  }
  const release = () => {
    if (--held === 0) deps.task.end()
  }

  const close = async (): Promise<void> => {
    if (!inBackground || working > 0 || closeAsked) return
    closeAsked = true
    try {
      // Read as the close starts, which can be well after the app left the screen.
      const left = await deps.task.remainingMs().catch(() => null)
      // A reopen while the time left was read has already cancelled this close, and the bridge,
      // not yet closing, answered it as nothing to do: a close sent now would not be cancelled.
      if (!closeAsked) return
      const { level, message } = report(await client.closeClient(closeWaitMs(left)))
      log(level, message)
    } catch (error) {
      log('error', `close failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const startClose = () => {
    hold()
    closing = Promise.all([closing, reopening])
      .then(close)
      .finally(() => {
        void deps.flushLog().finally(release)
      })
  }

  /** Cancels a close still waiting for outbound work; otherwise builds the Client again. */
  const reopen = (): Promise<void> => {
    closeAsked = false
    const startedMs = Date.now()
    return client.reopenClient().then(() => {
      log('info', `reopened in ${String(Date.now() - startedMs)} ms`)
      deps.onReopened()
    })
  }

  const onState = (state: string) => {
    if (state === 'background' && !inBackground) {
      inBackground = true
      void client
        .setReceiving(false)
        .catch((error: unknown) =>
          log(
            'warn',
            `pausing receiving failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
      startClose()
    } else if (state === 'active' && inBackground) {
      inBackground = false
      const resume = () =>
        client
          .setReceiving(true)
          .catch((error: unknown) =>
            log(
              'warn',
              `resuming receiving failed: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
      if (!closeAsked) {
        // Not closed, or not yet: the close sees the app back and does nothing.
        reopening = resume()
      } else {
        // Not chained behind the close, which may still be waiting.
        reopening = reopen()
          .then(resume)
          .catch((error: unknown) =>
            log(
              'error',
              `reopen failed: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
      }
      for (const go of waitingForFront.splice(0)) go()
    }
  }
  deps.onAppStateChange(onState)
  onState(deps.initialState)

  const onceInFront: WhileOpen = (run) =>
    new Promise((resolve, reject) => {
      const go = () => {
        reopening.then(run).then(resolve, reject)
      }
      if (inBackground) waitingForFront.push(go)
      else go()
    })

  const whileOpen: WhileOpen = async (run) => {
    hold()
    working++
    try {
      if (closeAsked)
        reopening = reopen().catch((error: unknown) =>
          log(
            'error',
            `reopen for work failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
      await reopening
      return await run()
    } finally {
      working--
      if (inBackground && working === 0) startClose()
      release()
    }
  }

  return { whileOpen, onceInFront }
}
