import type { AppLockFailure } from '@session/app'
import { AppLockSection, AppLockTimeoutChoice, AppLockView } from '@session/screens'
import { YStack } from '@session/ui'
import { defineStory, type AnyStory } from '@session/ui/catalog'

/** A phone's width: app lock is drawn on the phones and tablets only. */
const SCREEN_WIDTH = 390

/** Tall enough for the mark, the button and the longest failure under it. */
const SCREEN_HEIGHT = 560

const ignore = () => undefined

interface Lock {
  offered: boolean
  failure: AppLockFailure | null
  unlockNames: 'apple' | 'android'
}

interface Section {
  unavailable: boolean
  enabled: boolean
  timeoutSec: number
  unlockNames: 'apple' | 'android'
}

/**
 * The lock screen before it offers the button, which is the launch screen whatever the theme,
 * after a cancel and after each way it can fail; and Screen Security off, on, and in each
 * platform's words.
 */
export const APP_LOCK_SCENARIOS: readonly AnyStory[] = [
  defineStory<Lock>({
    component: 'appLock',
    story: 'states',
    width: SCREEN_WIDTH,
    sensitive: { rtl: true },
    variants: {
      waiting: { offered: false, failure: null, unlockNames: 'apple' },
      cancelled: { offered: true, failure: null, unlockNames: 'apple' },
      failed: { offered: true, failure: 'failed', unlockNames: 'apple' },
      lockout: { offered: true, failure: 'lockout', unlockNames: 'apple' },
      notAvailableIos: { offered: true, failure: 'notAvailable', unlockNames: 'apple' },
      notAvailableAndroid: { offered: true, failure: 'notAvailable', unlockNames: 'android' },
    },
    render: (lock) => (
      <YStack height={SCREEN_HEIGHT}>
        <AppLockView {...lock} onUnlock={ignore} />
      </YStack>
    ),
  }),
  defineStory<Section>({
    component: 'appLockSettings',
    story: 'section',
    width: SCREEN_WIDTH,
    sensitive: { rtl: true },
    variants: {
      off: { unavailable: false, enabled: false, timeoutSec: 0, unlockNames: 'apple' },
      onImmediately: { unavailable: false, enabled: true, timeoutSec: 0, unlockNames: 'apple' },
      onFiveMinutes: { unavailable: false, enabled: true, timeoutSec: 300, unlockNames: 'android' },
      noScreenLockAndroid: {
        unavailable: true,
        enabled: false,
        timeoutSec: 0,
        unlockNames: 'android',
      },
    },
    render: ({ unlockNames, unavailable, ...settings }) => (
      <YStack padding="$md">
        <AppLockSection
          settings={settings}
          unlockNames={unlockNames}
          unavailable={unavailable}
          onToggle={ignore}
          onTimeout={ignore}
        />
      </YStack>
    ),
  }),
  defineStory<{ selected: number }>({
    component: 'appLockSettings',
    story: 'timeout',
    width: SCREEN_WIDTH,
    sensitive: { rtl: true },
    variants: {
      immediately: { selected: 0 },
      oneHour: { selected: 3600 },
    },
    render: ({ selected }) => <AppLockTimeoutChoice selected={selected} onSelect={ignore} />,
  }),
]
