import type { ReactNode } from 'react'
import { Theme } from 'tamagui'

import { DEFAULT_THEME, themeName } from './themes'

/**
 * Draws its children in the default theme whatever the account's own: the native launch screen's
 * colours, which iOS also shows as the app-switcher cover. A screen drawn in them takes over from
 * either without a change of colour.
 */
export function LaunchTheme({ children }: { children: ReactNode }) {
  return <Theme name={themeName(DEFAULT_THEME)}>{children}</Theme>
}
