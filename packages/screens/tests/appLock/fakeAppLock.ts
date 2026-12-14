import type { AppLockOutcome, AppLockPort } from '@session/app'

/**
 * App lock for the tests: each prompt takes the next outcome queued, and going to the background
 * and back is a call the test makes.
 */
export function fakeAppLock(options: { available?: boolean } = {}) {
  const outcomes: AppLockOutcome[] = []
  const prompts: string[] = []
  let notify: ((background: boolean) => void) | null = null
  const port: AppLockPort = {
    unlockNames: 'apple',
    available: () => Promise.resolve(options.available ?? true),
    authenticate: (reason) => {
      prompts.push(reason)
      return Promise.resolve(outcomes.shift() ?? { outcome: 'cancelled' })
    },
    onBackgroundChange: (handler) => {
      notify = handler
      return () => {
        notify = null
      }
    },
  }
  return {
    port,
    prompts,
    queue: (outcome: AppLockOutcome) => {
      outcomes.push(outcome)
    },
    background: (background: boolean) => {
      notify?.(background)
    },
  }
}
