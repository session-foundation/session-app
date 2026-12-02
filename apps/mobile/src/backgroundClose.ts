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
  client: Pick<SessionClient, 'closeClient' | 'reopenClient'>
  /**
   * Calls back with the app's state as it is now, then with each change: `background`, `active`,
   * and the others. The first call matters: an app that left the screen before this was attached
   * sends no change until it comes back.
   */
  onAppStateChange: (listener: (state: string) => void) => void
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
 * Closes the database when the app leaves the screen and opens it again when the app comes back.
 *
 * **iOS only** (`clientLifecycle.ios.ts`). The database is in the app group, so the notification
 * extension can open it, and iOS kills an app suspended while holding a lock on a file in a shared
 * container (0xdead10cc): any write in flight at that moment is enough. A closed database holds
 * none. Android has no such rule, and its push handling runs in the app's own process.
 *
 * One close at a time: one that a return to the app cancelled still has to settle before the next
 * begins, and the next is skipped if the app came back meanwhile.
 */
export function closeClientInBackground(deps: BackgroundCloseDeps): void {
  const { client, log } = deps
  let inBackground = false
  /** The close under way, or the last one, settled or not. */
  let closing: Promise<unknown> = Promise.resolve()
  /** The reopen under way, or the last one: a close after a quick return waits for it too. */
  let reopening: Promise<unknown> = Promise.resolve()
  let closeAsked = false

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
    if (!inBackground) return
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

  deps.onAppStateChange((state) => {
    if (state === 'background' && !inBackground) {
      inBackground = true
      hold()
      closing = Promise.all([closing, reopening])
        .then(close)
        .finally(() => {
          void deps.flushLog().finally(release)
        })
    } else if (state === 'active' && inBackground) {
      inBackground = false
      if (!closeAsked) return
      closeAsked = false
      // Cancels a close still waiting for outbound work; otherwise builds the Client again,
      // answering once it is back. Not chained behind the close, which may still be waiting.
      const startedMs = Date.now()
      reopening = client
        .reopenClient()
        .then(() => {
          log('info', `reopened in ${String(Date.now() - startedMs)} ms`)
          deps.onReopened()
        })
        .catch((error: unknown) =>
          log('error', `reopen failed: ${error instanceof Error ? error.message : String(error)}`),
        )
    }
  })
}
