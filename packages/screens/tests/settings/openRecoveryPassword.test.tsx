import { afterEach, describe, expect, it, vi } from 'vitest'

import { memoryPorts, resetPorts, setPorts } from '@session/app'
import type { RecoveryPassword, SessionActions } from '@session/state'
import type { Modals } from '@session/ui'

import { hideAndLeave, openRecoveryPassword } from '#src/settings/RecoveryPasswordPage'

const SECRET: RecoveryPassword = { words: ['one', 'two'], seedHex: '00'.repeat(16) }

/** An owner check with nothing set up to ask with. */
const goAhead = () => Promise.resolve(true)

/** What happened, in order, across the ports and the modal stack. */
function setUp() {
  const calls: string[] = []
  const base = memoryPorts()
  setPorts(
    memoryPorts({
      window: {
        ...base.window,
        preventScreenCapture: (prevented) => {
          calls.push(prevented ? 'capture off' : 'capture on')
          return Promise.resolve()
        },
      },
    }),
  )
  const modals = {
    push: vi.fn(() => calls.push('push')),
    present: vi.fn(() => 'alert'),
    dismiss: vi.fn(),
    secureHost: vi.fn(() => calls.push('secure host')),
  } as unknown as Modals
  // The load starts once the owner check has answered, which may be after `load` is called.
  let loaded: RecoveryPassword | null = null
  let resolve: ((secret: RecoveryPassword) => void) | null = null
  const actions = {
    getRecoveryPassword: vi.fn(() => {
      calls.push('load')
      return new Promise<RecoveryPassword>((settle) => {
        if (loaded === null) resolve = settle
        else settle(loaded)
      })
    }),
    markRecoveryPasswordViewed: vi.fn(() => {
      calls.push('viewed')
      return Promise.resolve()
    }),
  } as unknown as SessionActions
  return {
    calls,
    modals,
    actions,
    load: (secret: RecoveryPassword) => {
      loaded = secret
      resolve?.(secret)
    },
  }
}

afterEach(() => {
  resetPorts()
})

describe('openRecoveryPassword', () => {
  it('blocks capture and redraws the host before the page is in it, and lets go after', async () => {
    const { calls, modals, actions, load } = setUp()
    openRecoveryPassword(modals, actions, goAhead)
    load(SECRET)
    await vi.waitFor(() => expect(calls).toContain('capture on'))
    expect(calls).toEqual(['capture off', 'load', 'secure host', 'push', 'viewed', 'capture on'])
  })

  it('asks the owner first, and loads nothing when the answer is no', async () => {
    const { calls, modals, actions, load } = setUp()
    let answer: (confirmed: boolean) => void = () => undefined
    const confirm = vi.fn(
      () =>
        new Promise<boolean>((settle) => {
          answer = settle
        }),
    )
    openRecoveryPassword(modals, actions, confirm)
    expect(confirm).toHaveBeenCalledWith('recoveryPassword')
    expect(calls).toEqual([])
    answer(false)
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(actions.getRecoveryPassword).not.toHaveBeenCalled()
    expect(modals.push).not.toHaveBeenCalled()

    // A refusal leaves the row free to be pressed again.
    openRecoveryPassword(modals, actions, goAhead)
    await vi.waitFor(() => expect(actions.getRecoveryPassword).toHaveBeenCalled())
    load(SECRET)
    await vi.waitFor(() => expect(calls).toContain('capture on'))
  })

  it('opens as a modal of its own from outside Settings, which saves the step all the same', async () => {
    const { calls, modals, actions, load } = setUp()
    openRecoveryPassword(modals, actions, goAhead, 'present')
    load(SECRET)
    await vi.waitFor(() => expect(calls).toContain('capture on'))
    expect(modals.push).not.toHaveBeenCalled()
    expect(modals.present).toHaveBeenCalledTimes(1)
    expect(calls).toContain('viewed')
  })

  it('does not count a page that failed to load as viewed', async () => {
    const { calls, modals } = setUp()
    const failing = {
      getRecoveryPassword: () => Promise.reject(new Error('hidden')),
      markRecoveryPasswordViewed: vi.fn(() => Promise.resolve()),
    } as unknown as SessionActions
    openRecoveryPassword(modals, failing, goAhead)
    await vi.waitFor(() => expect(calls).toContain('capture on'))
    expect(failing.markRecoveryPasswordViewed).not.toHaveBeenCalled()
  })

  it('opens one page for two presses while the words load', async () => {
    const { modals, actions, load } = setUp()
    openRecoveryPassword(modals, actions, goAhead)
    openRecoveryPassword(modals, actions, goAhead)
    load(SECRET)
    await vi.waitFor(() => expect(modals.push).toHaveBeenCalled())
    expect(modals.push).toHaveBeenCalledTimes(1)
  })
})

describe('hideAndLeave', () => {
  function stack() {
    const calls: string[] = []
    const modals = {
      lock: vi.fn(() => calls.push('lock')),
      dismiss: vi.fn(() => calls.push('dismiss')),
      pop: vi.fn(() => calls.push('pop')),
    } as unknown as Modals
    return { calls, modals }
  }

  it('goes back to Settings once hidden', async () => {
    const { calls, modals } = stack()
    hideAndLeave(
      modals,
      'alert',
      () => Promise.resolve(),
      () => calls.push('failed'),
    )
    await vi.waitFor(() => expect(calls).toContain('pop'))
    expect(calls).toEqual(['lock', 'dismiss', 'pop'])
  })

  it('stays on the page and says so when hiding fails', async () => {
    const { calls, modals } = stack()
    hideAndLeave(
      modals,
      'alert',
      () => Promise.reject(new Error('not stored')),
      () => calls.push('failed'),
    )
    await vi.waitFor(() => expect(calls).toContain('failed'))
    expect(calls).toEqual(['lock', 'dismiss', 'failed'])
  })
})
