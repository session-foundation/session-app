import { describe, expect, it } from 'vitest'

import { locksOnReturn, parseAppLock } from '#src/appLock'

describe('app lock settings', () => {
  it('read anything unrecognised as off, or as Immediately', () => {
    expect(parseAppLock(undefined, undefined)).toEqual({ enabled: false, timeoutSec: 0 })
    expect(parseAppLock('on', '300')).toEqual({ enabled: true, timeoutSec: 300 })
    expect(parseAppLock('yes', '42')).toEqual({ enabled: false, timeoutSec: 0 })
  })
})

describe('coming back to the app', () => {
  const fiveMinutes = { enabled: true, timeoutSec: 300 }

  it('locks once the time away reaches the timeout, and not before', () => {
    expect(locksOnReturn(fiveMinutes, 1_000, 1_000 + 299_999)).toBe(false)
    expect(locksOnReturn(fiveMinutes, 1_000, 1_000 + 300_000)).toBe(true)
  })

  it('locks at once on Immediately', () => {
    expect(locksOnReturn({ enabled: true, timeoutSec: 0 }, 1_000, 1_000)).toBe(true)
  })

  it('locks when the clock went backwards, which would make any absence look short', () => {
    expect(locksOnReturn(fiveMinutes, 10_000, 9_000)).toBe(true)
  })

  it('never locks with the lock off, or without having left', () => {
    expect(locksOnReturn({ enabled: false, timeoutSec: 0 }, 1_000, 900_000)).toBe(false)
    expect(locksOnReturn(fiveMinutes, null, 900_000)).toBe(false)
  })
})
