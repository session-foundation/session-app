import { describe, expect, it } from 'vitest'

import {
  APP_PASSWORD_SNOOZE_MS,
  createSentFiveMessages,
  NO_SECURE_ACCOUNT_PROGRESS,
  readSecureAccountProgress,
  SECURE_ACCOUNT_PREFS,
  secureAccountPages,
  secureAccountProgressShare,
  snoozedAppPassword,
  type SecureAccountInputs,
  type SecureAccountProgress,
} from '#src/secureAccount'

const NOW_MS = 1_800_000_000_000

function inputs(
  progress: Partial<SecureAccountProgress> = {},
  rest: Partial<Omit<SecureAccountInputs, 'progress'>> = {},
): SecureAccountInputs {
  return {
    progress: { ...NO_SECURE_ACCOUNT_PROGRESS, sentFiveMessages: true, ...progress },
    recoveryPasswordHidden: false,
    appPassword: { set: false },
    nowMs: NOW_MS,
    ...rest,
  }
}

describe('secure account pages', () => {
  it('waits, for a new account, until it has sent 5 messages', () => {
    expect(secureAccountPages(inputs({ sentFiveMessages: false }))).toEqual([])
  })

  it('does not wait for a restored account, which opens on the app password page', () => {
    expect(secureAccountPages(inputs({ sentFiveMessages: false, accountRestored: true }))).toEqual([
      'appPassword',
    ])
  })

  it('shows both pages, recovery password first, when nothing is done', () => {
    expect(secureAccountPages(inputs())).toEqual(['recoveryPassword', 'appPassword'])
  })

  it('shows only the app password page once the recovery password is viewed or hidden', () => {
    expect(secureAccountPages(inputs({ recoveryPasswordViewed: true }))).toEqual(['appPassword'])
    expect(secureAccountPages(inputs({}, { recoveryPasswordHidden: true }))).toEqual([
      'appPassword',
    ])
  })

  it('shows only the recovery password page once an app password is set', () => {
    expect(secureAccountPages(inputs({}, { appPassword: { set: true } }))).toEqual([
      'recoveryPassword',
    ])
  })

  it('is the recovery password page alone where there is no app password to offer', () => {
    expect(secureAccountPages(inputs({}, { appPassword: null }))).toEqual(['recoveryPassword'])
    expect(
      secureAccountPages(
        inputs({ sentFiveMessages: false, accountRestored: true }, { appPassword: null }),
      ),
    ).toEqual([])
  })

  it('hides when both are done', () => {
    expect(
      secureAccountPages(inputs({ recoveryPasswordViewed: true }, { appPassword: { set: true } })),
    ).toEqual([])
  })

  describe('snoozing the app password page', () => {
    const once = snoozedAppPassword(NO_SECURE_ACCOUNT_PROGRESS, NOW_MS)

    it('drops it for 30 days, falling back to the recovery password page', () => {
      expect(once).toEqual({
        appPasswordSnoozeCount: 1,
        appPasswordSnoozedUntilMs: NOW_MS + APP_PASSWORD_SNOOZE_MS,
      })
      expect(secureAccountPages(inputs(once))).toEqual(['recoveryPassword'])
      expect(
        secureAccountPages(inputs(once, { nowMs: NOW_MS + APP_PASSWORD_SNOOZE_MS - 1 })),
      ).toEqual(['recoveryPassword'])
    })

    it('brings it back once the 30 days are over', () => {
      expect(secureAccountPages(inputs(once, { nowMs: NOW_MS + APP_PASSWORD_SNOOZE_MS }))).toEqual([
        'recoveryPassword',
        'appPassword',
      ])
    })

    it('drops it for good the second time', () => {
      const twice = snoozedAppPassword(
        { ...NO_SECURE_ACCOUNT_PROGRESS, ...once },
        NOW_MS + APP_PASSWORD_SNOOZE_MS,
      )
      expect(twice.appPasswordSnoozeCount).toBe(2)
      expect(
        secureAccountPages(
          inputs(
            { ...twice, recoveryPasswordViewed: true },
            { nowMs: NOW_MS + 10 * APP_PASSWORD_SNOOZE_MS },
          ),
        ),
      ).toEqual([])
    })
  })

  it('fills the progress bar by steps done, and has none with one step', () => {
    expect(secureAccountProgressShare(inputs())).toBe(0)
    expect(secureAccountProgressShare(inputs({}, { appPassword: { set: true } }))).toBe(0.5)
    expect(secureAccountProgressShare(inputs({ recoveryPasswordViewed: true }))).toBe(0.5)
    expect(
      secureAccountProgressShare(
        inputs({ recoveryPasswordViewed: true }, { appPassword: { set: true } }),
      ),
    ).toBe(1)
    expect(secureAccountProgressShare(inputs({}, { appPassword: null }))).toBeNull()
  })
})

describe('reading the stored progress', () => {
  it('reads flags and counts, and treats anything malformed as unset', async () => {
    const stored: Record<string, string> = {
      [SECURE_ACCOUNT_PREFS.recoveryPasswordViewed]: '1',
      [SECURE_ACCOUNT_PREFS.sentFiveMessages]: 'yes',
      [SECURE_ACCOUNT_PREFS.appPasswordSnoozeCount]: '1',
      [SECURE_ACCOUNT_PREFS.appPasswordSnoozedUntilMs]: 'soon',
    }
    expect(await readSecureAccountProgress((key) => Promise.resolve(stored[key]))).toEqual({
      recoveryPasswordViewed: true,
      accountRestored: false,
      sentFiveMessages: false,
      appPasswordSnoozeCount: 1,
      appPasswordSnoozedUntilMs: 0,
    })
  })
})

/** A deferred promise, to hold a count open while a send lands. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

function harness(options: { stored?: number; counted?: number } = {}) {
  const state = {
    counted: options.counted ?? 0,
    stored: options.stored ?? 0,
    unlocked: false,
    storedReads: 0,
    holdStored: null as Promise<void> | null,
  }
  const sentFive = createSentFiveMessages({
    readCounted: () => Promise.resolve(state.counted),
    writeCounted: (count) => {
      state.counted = count
      return Promise.resolve()
    },
    countStored: async (limit) => {
      state.storedReads += 1
      const read = Math.min(state.stored, limit)
      if (state.holdStored !== null) await state.holdStored
      return read
    },
    isUnlocked: () => state.unlocked,
    unlock: () => {
      state.unlocked = true
      return Promise.resolve()
    },
    warn: () => undefined,
  })
  return { state, sentFive }
}

describe('sent five messages', () => {
  it('is reached by 5 messages already stored, as for history from before this build', async () => {
    const { state, sentFive } = harness({ stored: 5 })
    await sentFive.refresh()
    expect(state.unlocked).toBe(true)
  })

  it('is reached by 5 sends even when none of them are stored any more', async () => {
    const { state, sentFive } = harness()
    for (let i = 0; i < 4; i++) await sentFive.refresh({ justSent: true })
    expect(state.unlocked).toBe(false)
    await sentFive.refresh({ justSent: true })
    expect(state).toMatchObject({ counted: 5, unlocked: true })
  })

  it('counts sends that happen at the same time', async () => {
    const { state, sentFive } = harness({ counted: 3 })
    await Promise.all([sentFive.refresh({ justSent: true }), sentFive.refresh({ justSent: true })])
    expect(state).toMatchObject({ counted: 5, unlocked: true })
  })

  it('sees the fifth send when it lands while an earlier check is still counting', async () => {
    const { state, sentFive } = harness({ counted: 3 })
    const hold = deferred<undefined>()
    state.holdStored = hold.promise
    // The 4th send's check reads the stored count and waits on it...
    const fourth = sentFive.refresh({ justSent: true })
    await Promise.resolve()
    await Promise.resolve()
    // ...while the 5th lands.
    const fifth = sentFive.refresh({ justSent: true })
    hold.resolve(undefined)
    await Promise.all([fourth, fifth])
    expect(state).toMatchObject({ counted: 5, unlocked: true })
  })

  it('does not add the two counts together', async () => {
    const { state, sentFive } = harness({ stored: 3, counted: 3 })
    await sentFive.refresh()
    expect(state.unlocked).toBe(false)
  })

  it('stops counting once reached', async () => {
    const { state, sentFive } = harness({ stored: 5 })
    await sentFive.refresh()
    const reads = state.storedReads
    await sentFive.refresh({ justSent: true })
    expect(state).toMatchObject({ storedReads: reads, counted: 0 })
  })

  it('reads the stored count again for a different account', async () => {
    const { state, sentFive } = harness({ counted: 4 })
    await sentFive.refresh()
    state.counted = 0
    sentFive.reset()
    await sentFive.refresh({ justSent: true })
    expect(state).toMatchObject({ counted: 1, unlocked: false })
  })
})
