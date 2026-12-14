import { withAppLockHeld, type AppLockFailure, type AppLockPort } from '@session/app'
import {
  authenticateAsync,
  getEnrolledLevelAsync,
  SecurityLevel,
  type LocalAuthenticationError,
} from 'expo-local-authentication'
import { requireNativeModule } from 'expo'
import { AppState, Platform } from 'react-native'

interface BootClockModule {
  elapsedMs(): number
}

const BootClock = requireNativeModule<BootClockModule>('BootClock')

/** The platform's errors as the lock screen tells them apart; null for a cancel. */
function failureOf(error: LocalAuthenticationError): AppLockFailure | null {
  switch (error) {
    case 'user_cancel':
    case 'app_cancel':
    case 'system_cancel':
    case 'user_fallback':
      return null
    case 'lockout':
      return 'lockout'
    case 'not_enrolled':
    case 'not_available':
    case 'passcode_not_set':
      return 'notAvailable'
    default:
      return 'failed'
  }
}

/**
 * App lock on the device's own authentication, as legacy iOS asks for it: the device owner, so
 * Face ID or a fingerprint falls back to the passcode rather than locking somebody out.
 */
export const mobileAppLock: AppLockPort = {
  unlockNames: Platform.OS === 'ios' ? 'apple' : 'android',
  available: async () => (await getEnrolledLevelAsync()) !== SecurityLevel.NONE,
  authenticate: (reason) =>
    // Held: on some Android devices the prompt is an activity of its own, which puts the app in
    // the background without anybody leaving it.
    withAppLockHeld(async () => {
      const result = await authenticateAsync({
        promptMessage: reason,
        disableDeviceFallback: false,
      })
      if (result.success) return { outcome: 'unlocked' }
      const failure = failureOf(result.error)
      return failure === null ? { outcome: 'cancelled' } : { outcome: 'failed', failure }
    }),
  onBackgroundChange: (handler) => {
    let background = AppState.currentState === 'background'
    // Only the changes: iOS passes through `inactive` both ways, which is no change here.
    const subscription = AppState.addEventListener('change', (state) => {
      if ((state === 'background') === background) return
      background = state === 'background'
      handler(background)
    })
    return () => {
      subscription.remove()
    }
  },
  clockMs: () => BootClock.elapsedMs(),
}
