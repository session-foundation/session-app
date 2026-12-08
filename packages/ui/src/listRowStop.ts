import { isWeb } from 'tamagui'

import { useForcedFocus } from './interactionOverride'
import { focusRing } from './keyboardPress'
import { useListStop } from './listFocus'

/** Inside the row, which runs the list's full width: an outline outside it would be clipped. */
const ROW_RING = focusRing({ onAccent: false, offset: -2, radius: 0 })

/**
 * What makes a whole list row its list's tab stop on the desktop: the stop itself, a button's role
 * and an inset focus ring. Spread on the row's own stack. Empty on native, and outside a list with
 * `rovingFocus`.
 *
 * The keys are the list's, so the row needs no handler of its own: Enter and Space press it through
 * `onRowActivate`, and the Menu key opens its menu through `onRowMenu`.
 */
export function useListRowStop() {
  const stop = useListStop()
  const forcedFocus = useForcedFocus()
  if (!isWeb || stop === null) return {}
  return {
    ref: stop.ref,
    tabIndex: stop.tabIndex,
    role: 'button',
    focusVisibleStyle: ROW_RING,
    ...forcedFocus,
  } as const
}
