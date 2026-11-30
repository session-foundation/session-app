import { describe, expect, it, vi } from 'vitest'

import { followNotificationYou } from '#src/notificationYou'

/** Lets every queued continuation run. */
const drain = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the word a mention of the person becomes', () => {
  it('is saved now and again in each new language', () => {
    let word = 'You'
    let changed: () => void = () => {}
    const client = { setNotificationYou: vi.fn(() => Promise.resolve()) }
    followNotificationYou({
      client,
      word: () => word,
      onLocaleChange: (listener) => {
        changed = listener
      },
      log: vi.fn(),
    })
    word = 'Vous'
    changed()
    expect(client.setNotificationYou.mock.calls).toEqual([['You'], ['Vous']])
  })

  it('logs a refusal rather than leaving it unhandled', async () => {
    const log = vi.fn()
    followNotificationYou({
      client: { setNotificationYou: () => Promise.reject(new Error('refused')) },
      word: () => 'You',
      onLocaleChange: () => {},
      log,
    })
    await drain()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('refused'))
  })
})
