import type { AppLockOutcome, AppLockPort } from '@session/app'

/**
 * App lock for the tests: each prompt takes the next outcome queued, and going to the background
 * and back is a call the test makes.
 */
export function fakeAppLock(
  options: { available?: boolean; unlockNames?: AppLockPort['unlockNames'] } = {},
) {
  const outcomes: (AppLockOutcome | Promise<AppLockOutcome>)[] = []
  const prompts: string[] = []
  let notify: ((background: boolean) => void) | null = null
  let clockMs = 0
  const port: AppLockPort = {
    unlockNames: options.unlockNames ?? 'apple',
    available: () => Promise.resolve(options.available ?? true),
    authenticate: (reason) => {
      prompts.push(reason)
      return Promise.resolve(outcomes.shift() ?? { outcome: 'cancelled' as const })
    },
    onBackgroundChange: (handler) => {
      notify = handler
      return () => {
        notify = null
      }
    },
    clockMs: () => clockMs,
  }
  return {
    port,
    prompts,
    /** The next prompt's outcome; a promise keeps the prompt up until it settles. */
    queue: (outcome: AppLockOutcome | Promise<AppLockOutcome>) => {
      outcomes.push(outcome)
    },
    background: (background: boolean) => {
      notify?.(background)
    },
    /** Moves the lock's clock on, as time away would. */
    wait: (ms: number) => {
      clockMs += ms
    },
  }
}
