import type { DeliveryMode } from '@session/state'

import { flag } from './flags'
import type { DeliveryModeOffer, NotificationsPort } from './ports'

/** The modes as this device offers them, with the developer flag that makes Instant usable. */
export function deliveryOffers(notifications: NotificationsPort): readonly DeliveryModeOffer[] {
  // The flag is a way to look at the screens, not a second source of truth: see its entry in the
  // flag table for why Instant is otherwise unreachable on a development machine.
  if (!flag('forceInstantAvailable')) return notifications.deliveryModes
  return notifications.deliveryModes.map((offer) =>
    offer.mode === 'instant' ? { ...offer, unavailable: null } : offer,
  )
}

/** The first mode that can be used, which is the recommended one; null when none can. */
export function recommendedMode(offers: readonly DeliveryModeOffer[]): DeliveryMode | null {
  return offers.find((offer) => offer.unavailable === null)?.mode ?? null
}

/**
 * The mode the app acts on and shows as chosen: the stored choice where it can be used here, and
 * otherwise the recommended one, or Only while open where nothing else can be used. Null before
 * there is a choice, and the stored choice as it is where no modes are offered at all.
 *
 * The stored choice is never replaced, so it applies again once it can be used. That happens only
 * at a later launch, since the network is fixed by the build and the push service by the device,
 * so the mode never changes under someone looking at it.
 */
export function effectiveDeliveryMode(
  stored: DeliveryMode | null,
  offers: readonly DeliveryModeOffer[],
): DeliveryMode | null {
  if (stored === null || offers.length === 0) return stored
  if (offers.some((offer) => offer.mode === stored && offer.unavailable === null)) return stored
  return recommendedMode(offers) ?? 'while-open'
}
