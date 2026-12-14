/**
 * Leaving the app that app lock should not count: while held, going to the background does not
 * start the lock's clock.
 *
 * The app's own trips out -- the system's photo and file pickers, the share sheet, and the lock's
 * own Face ID prompt, which makes the app inactive on iOS -- are not somebody walking away, and a
 * lock set to Immediately would otherwise lock behind every one of them.
 *
 * Module scope rather than the store: the pickers are platform code with no store to hand, and
 * what is held is a fact about this process, not the account.
 */
let holders = 0

/** Holds until the returned release is called; each release counts once. */
export function holdAppLock(): () => void {
  holders += 1
  let released = false
  return () => {
    if (released) return
    released = true
    holders -= 1
  }
}

export function isAppLockHeld(): boolean {
  return holders > 0
}

/** `run`, with the app lock held until it settles. */
export async function withAppLockHeld<T>(run: () => Promise<T>): Promise<T> {
  const release = holdAppLock()
  try {
    return await run()
  } finally {
    release()
  }
}
