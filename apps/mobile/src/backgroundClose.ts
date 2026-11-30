import type { ClientClosed, SessionClient } from '@session/client'

/**
 * How long a close waits for outbound work to end before it lets the Client go anyway. A send
 * still going then shows as interrupted, and is retried by hand.
 */
export const CLOSE_WAIT_MS = 10_000

/**
 * When the database's SQL is interrupted if destroying the Client is still not done, counted from
 * the start of the close: as the app leaves the screen, unless an earlier close or reopen is still
 * settling. iOS gives about 26 s from leaving the screen (measured on an iPhone X); this leaves the
 * rest for the rollback and the log, and for the notification extension, which waits for the app
 * to let go of the database before it can open it. Shorter where less time is left: see
 * `closeTimings`.
 */
export const CLOSE_INTERRUPT_MS = 15_000

/**
 * What a close keeps back of the background time left once it interrupts the SQL: for the
 * rollback, writing the log out and ending the task, since iOS kills an app that still holds one
 * when the time runs out.
 */
export const CLOSE_MARGIN_MS = 5_000

/** The least a close leaves for destroying the Client after it stops waiting for outbound work. */
export const CLOSE_DESTROY_MS = 5_000

/**
 * The close's wait and interrupt for the background time left: `CLOSE_WAIT_MS` and
 * `CLOSE_INTERRUPT_MS` when there is room for them, shorter when there is not, as after a reply
 * from a notification has used most of it. Null left means iOS sets no limit yet.
 *
 * The SQL is interrupted at the deadline because nothing can interrupt it once the time is up: the
 * expiry handler has to end the task at once, and the app is suspended as it does.
 */
export function closeTimings(remainingMs: number | null): { waitMs: number; interruptMs: number } {
  const interruptMs =
    remainingMs === null
      ? CLOSE_INTERRUPT_MS
      : Math.max(0, Math.min(CLOSE_INTERRUPT_MS, remainingMs - CLOSE_MARGIN_MS))
  return {
    waitMs: Math.max(0, Math.min(CLOSE_WAIT_MS, interruptMs - CLOSE_DESTROY_MS)),
    interruptMs,
  }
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
 * The close's outcome as one log line: error level where something was lost, critical where SQL was
 * still running when the app came back. Nothing in libsession should run that long, so that one is
 * a bug to find, and the app has rolled it back to be usable again.
 *
 * **No thirteen plain words in a row.** Before a line reaches the log file, the sweep replaces any
 * run of 13 or more plain words with `<13 words>`, because that is the shape of a recovery phrase
 * (`WORD_RUN` in `packages/logging/src/sweep.ts`). A long English sentence would be redacted the
 * same way, so each message here keeps a number or a colon close enough to break the run.
 */
function report(result: ClientClosed): { level: 'info' | 'error' | 'critical'; message: string } {
  if (!result.closed)
    return { level: 'info', message: `close cancelled after ${String(result.waitedMs)} ms` }
  const timing =
    `closed after waiting ${String(result.waitedMs)} ms for outbound work, ` +
    `in ${String(result.closeMs)} ms`
  const lost = [
    ...(result.outboundBusy ? ['a send still in flight will show as interrupted'] : []),
    ...(result.interruptedForReopen
      ? [
          `SQL was still running ${String(result.closeMs)} ms into the close when the app ` +
            'came back: interrupted and rolled back',
        ]
      : result.interrupted
        ? ['the database was interrupted and its statement rolled back']
        : []),
  ]
  if (lost.length === 0) return { level: 'info', message: timing }
  return {
    level: result.interruptedForReopen ? 'critical' : 'error',
    message: `${timing}: ${lost.join('; ')}`,
  }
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
      const { waitMs, interruptMs } = closeTimings(left)
      const { level, message } = report(await client.closeClient(waitMs, interruptMs))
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
