/**
 * The "Secure your account" prompt: which of its steps are left, and when it starts asking.
 *
 * The same rules as every legacy client's: the prompt waits until a new account has sent 5
 * messages, then lists what is still to do -- save the recovery password, then set an app password
 * where the platform has one. Pure, apart from `createSentFiveMessages`, which takes its storage as
 * arguments.
 */

/** Messages a new account sends, outside communities, before the prompt shows. */
export const SENT_MESSAGES_BEFORE_PROMPT = 5

/** The app password step can be put off once, for this long, and then turned down for good. */
export const APP_PASSWORD_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Where each piece is kept: device-local preferences, never the synced user config. They describe
 * this device's history, and synced they would prompt a newly linked device that has nothing on
 * it to lose. After the namespace, named as legacy Desktop names them.
 */
export const SECURE_ACCOUNT_PREFS = {
  recoveryPasswordViewed: 'secureAccount.recoveryPasswordViewed',
  accountRestored: 'secureAccount.accountRestored',
  sentMessagesCounted: 'secureAccount.sentMessagesCounted',
  sentFiveMessages: 'secureAccount.sentFiveMessages',
  appPasswordSnoozeCount: 'secureAccount.appPasswordPromptSnoozeCount',
  appPasswordSnoozedUntilMs: 'secureAccount.appPasswordPromptSnoozedUntil',
} as const

/** What this device has stored about the prompt. */
export interface SecureAccountProgress {
  /** The recovery password page has been opened here. */
  recoveryPasswordViewed: boolean
  /** The account was restored here from its recovery password, which is as good as viewing it. */
  accountRestored: boolean
  /** 5 messages have been sent; never counted again once set. */
  sentFiveMessages: boolean
  appPasswordSnoozeCount: number
  appPasswordSnoozedUntilMs: number
}

export const NO_SECURE_ACCOUNT_PROGRESS: SecureAccountProgress = {
  recoveryPasswordViewed: false,
  accountRestored: false,
  sentFiveMessages: false,
  appPasswordSnoozeCount: 0,
  appPasswordSnoozedUntilMs: 0,
}

const TRUE = '1'

function parseCount(value: string | undefined): number {
  const count = Number(value)
  return Number.isFinite(count) && count > 0 ? count : 0
}

/** The stored progress, from the preferences named in `SECURE_ACCOUNT_PREFS`. */
export async function readSecureAccountProgress(
  getPref: (key: string) => Promise<string | undefined>,
): Promise<SecureAccountProgress> {
  const [viewed, restored, sentFive, snoozeCount, snoozedUntil] = await Promise.all([
    getPref(SECURE_ACCOUNT_PREFS.recoveryPasswordViewed),
    getPref(SECURE_ACCOUNT_PREFS.accountRestored),
    getPref(SECURE_ACCOUNT_PREFS.sentFiveMessages),
    getPref(SECURE_ACCOUNT_PREFS.appPasswordSnoozeCount),
    getPref(SECURE_ACCOUNT_PREFS.appPasswordSnoozedUntilMs),
  ])
  return {
    recoveryPasswordViewed: viewed === TRUE,
    accountRestored: restored === TRUE,
    sentFiveMessages: sentFive === TRUE,
    appPasswordSnoozeCount: parseCount(snoozeCount),
    appPasswordSnoozedUntilMs: parseCount(snoozedUntil),
  }
}

/** How a flag is written, so that `readSecureAccountProgress` reads it back as set. */
export const SECURE_ACCOUNT_FLAG = TRUE

export type SecureAccountPage = 'recoveryPassword' | 'appPassword'

export interface SecureAccountInputs {
  progress: SecureAccountProgress
  recoveryPasswordHidden: boolean
  /**
   * Whether this platform has an app password to offer, and whether one is set. Null where it has
   * none, which is every platform until there is an app password: the prompt is then the recovery
   * password step on its own, as on legacy iOS and Android.
   */
  appPassword: { set: boolean } | null
  nowMs: number
}

/** A new account waits for its 5 messages; a restored one does not wait. */
export function isPromptUnlocked({ progress }: Pick<SecureAccountInputs, 'progress'>): boolean {
  return progress.accountRestored || progress.sentFiveMessages
}

/** Viewed, hidden for good, or entered to restore the account. */
export function isRecoveryPasswordDone({
  progress,
  recoveryPasswordHidden,
}: Pick<SecureAccountInputs, 'progress' | 'recoveryPasswordHidden'>): boolean {
  return progress.recoveryPasswordViewed || progress.accountRestored || recoveryPasswordHidden
}

/** Put off once until the snooze ends; put off a second time, gone for good. */
export function isAppPasswordPending({
  progress,
  appPassword,
  nowMs,
}: Pick<SecureAccountInputs, 'progress' | 'appPassword' | 'nowMs'>): boolean {
  if (appPassword === null || appPassword.set || progress.appPasswordSnoozeCount >= 2) return false
  return !(progress.appPasswordSnoozeCount === 1 && nowMs < progress.appPasswordSnoozedUntilMs)
}

/**
 * The pages still to do, in order, one step to a page. Empty when the prompt is still waiting or
 * there is nothing left, and the banner hides. A snoozed app password page drops out, leaving the
 * recovery password page on its own if that is not done.
 */
export function secureAccountPages(inputs: SecureAccountInputs): SecureAccountPage[] {
  if (!isPromptUnlocked(inputs)) return []
  const pages: SecureAccountPage[] = []
  if (!isRecoveryPasswordDone(inputs)) pages.push('recoveryPassword')
  if (isAppPasswordPending(inputs)) pages.push('appPassword')
  return pages
}

/**
 * The share of the steps that are done, for the banner's progress bar: 0, 0.5 or 1. The app
 * password counts on either page. Null where there is only the one step, with nothing to measure.
 */
export function secureAccountProgressShare(
  inputs: Pick<SecureAccountInputs, 'progress' | 'recoveryPasswordHidden' | 'appPassword'>,
): number | null {
  if (inputs.appPassword === null) return null
  return (Number(isRecoveryPasswordDone(inputs)) + Number(inputs.appPassword.set)) / 2
}

/** The snooze after putting the app password page off once more. */
export function snoozedAppPassword(
  progress: SecureAccountProgress,
  nowMs: number,
): Pick<SecureAccountProgress, 'appPasswordSnoozeCount' | 'appPasswordSnoozedUntilMs'> {
  return {
    appPasswordSnoozeCount: progress.appPasswordSnoozeCount + 1,
    appPasswordSnoozedUntilMs: nowMs + APP_PASSWORD_SNOOZE_MS,
  }
}

export interface SentFiveMessagesDeps {
  /** The stored count of messages sent since counting began. */
  readCounted: () => Promise<number>
  writeCounted: (count: number) => Promise<void>
  /** Outgoing messages already stored outside communities, counted up to `limit` and no more. */
  countStored: (limit: number) => Promise<number>
  isUnlocked: () => boolean
  /** Records the 5 messages for good. */
  unlock: () => Promise<void>
  warn: (message: string) => void
}

/**
 * Waits for 5 sent messages, then records it for good and stops counting. Two counts, either of
 * which reaching 5 is enough, never added together:
 * - the messages already stored, which covers history from before this build;
 * - a stored count of messages as they are sent, so a message that disappears or is deleted still
 *   counts, and someone using disappearing messages gets there too.
 *
 * `refresh` runs at start-up, and after each counted send with `justSent`.
 */
export function createSentFiveMessages(deps: SentFiveMessagesDeps): {
  refresh: (options?: { justSent?: boolean }) => Promise<void>
  /** Forgets the cached count, for a different account. */
  reset: () => void
} {
  let counted: Promise<number> | null = null
  let cached = 0
  let pending: Promise<void> | null = null

  const loadCounted = (): Promise<number> => {
    counted ??= deps.readCounted().then((count) => {
      cached = count
      return count
    })
    return counted
  }

  const check = async (): Promise<void> => {
    await loadCounted()
    const count =
      cached >= SENT_MESSAGES_BEFORE_PROMPT
        ? cached
        : await deps.countStored(SENT_MESSAGES_BEFORE_PROMPT)
    if (count >= SENT_MESSAGES_BEFORE_PROMPT) await deps.unlock()
  }

  return {
    async refresh({ justSent = false } = {}): Promise<void> {
      if (deps.isUnlocked()) return
      if (justSent) {
        await loadCounted()
        // Counted in memory before the write is awaited, so two sends at once both count.
        cached += 1
        await deps.writeCounted(cached)
      }
      // A check already running may have read the count before this send: wait for it, then
      // check again, so the send that reaches 5 is always seen.
      const waitedFor = pending
      if (waitedFor !== null) {
        await waitedFor
        if (deps.isUnlocked()) return
      }
      pending ??= check()
        .catch((error: unknown) => {
          deps.warn(`could not count sent messages: ${String(error)}`)
        })
        .finally(() => {
          pending = null
        })
      await pending
    },

    reset(): void {
      counted = null
      cached = 0
    },
  }
}
