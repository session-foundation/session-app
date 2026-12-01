import { describe, expect, it } from 'vitest'

import { effectiveDeliveryMode, recommendedMode } from '#src/deliveryModes'
import type { DeliveryModeOffer } from '#src/ports'

/** An F-Droid build: no push service, so Instant cannot be used. */
const NO_PUSH: readonly DeliveryModeOffer[] = [
  { mode: 'instant', unavailable: 'build' },
  { mode: 'always-connected', unavailable: null },
  { mode: 'periodic', unavailable: null },
  { mode: 'while-open', unavailable: null },
]

describe('the delivery modes as offered', () => {
  it('recommends the first that can be used without asking for more', () => {
    expect(recommendedMode([{ mode: 'instant', unavailable: null }, ...NO_PUSH.slice(1)])).toBe(
      'instant',
    )
    // Always connected needs the person to allow a running service, so Periodic comes first.
    expect(recommendedMode(NO_PUSH)).toBe('periodic')
    expect(recommendedMode([{ mode: 'instant', unavailable: 'device' }])).toBeNull()
  })

  it('keeps a stored mode that can be used here', () => {
    expect(effectiveDeliveryMode('periodic', NO_PUSH)).toBe('periodic')
  })

  it('falls back to the recommended mode for one that cannot', () => {
    expect(effectiveDeliveryMode('instant', NO_PUSH)).toBe('periodic')
    // Always connected is Android's, so a choice carried to iOS is not offered at all.
    expect(
      effectiveDeliveryMode('always-connected', [
        { mode: 'instant', unavailable: null },
        { mode: 'periodic', unavailable: null },
      ]),
    ).toBe('instant')
    expect(effectiveDeliveryMode('instant', [{ mode: 'instant', unavailable: 'network' }])).toBe(
      'while-open',
    )
  })

  it('has no mode before one is chosen, and leaves the choice alone where none are offered', () => {
    expect(effectiveDeliveryMode(null, NO_PUSH)).toBeNull()
    expect(effectiveDeliveryMode('instant', [])).toBe('instant')
  })
})
