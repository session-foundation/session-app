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
  prompting: boolean
  failure: AppLockFailure | null
  unlockNames: 'apple' | 'android'
}

interface Section {
  enabled: boolean
  timeoutSec: number
  unlockNames: 'apple' | 'android'
}

/**
 * The lock screen while the system prompt is up and after each way it can fail, and Screen
 * Security off, on, and in each platform's words.
 */
export const APP_LOCK_SCENARIOS: readonly AnyStory[] = [
  defineStory<Lock>({
    component: 'appLock',
    story: 'states',
    width: SCREEN_WIDTH,
    sensitive: { rtl: true },
    variants: {
      locked: { prompting: false, failure: null, unlockNames: 'apple' },
      prompting: { prompting: true, failure: null, unlockNames: 'apple' },
      failed: { prompting: false, failure: 'failed', unlockNames: 'apple' },
      lockout: { prompting: false, failure: 'lockout', unlockNames: 'apple' },
      notAvailableIos: { prompting: false, failure: 'notAvailable', unlockNames: 'apple' },
      notAvailableAndroid: { prompting: false, failure: 'notAvailable', unlockNames: 'android' },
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
      off: { enabled: false, timeoutSec: 0, unlockNames: 'apple' },
      onImmediately: { enabled: true, timeoutSec: 0, unlockNames: 'apple' },
      onFiveMinutes: { enabled: true, timeoutSec: 300, unlockNames: 'android' },
    },
    render: ({ unlockNames, ...settings }) => (
      <YStack padding="$md">
        <AppLockSection
          settings={settings}
          unlockNames={unlockNames}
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
