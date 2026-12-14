import type { AppLockFailure, AppLockPort } from '@session/app'
import { PENDING_COPY, tr } from '@session/localization'

/**
 * What the screen says about a prompt that failed: legacy iOS's messages. The no-passcode one names
 * iOS Settings, so Android has its own.
 */
export function failureCopy(failure: AppLockFailure, unlockNames: AppLockPort['unlockNames']) {
  switch (failure) {
    case 'lockout':
      return tr('authenticateFailedTooManyAttempts')
    case 'notAvailable':
      return unlockNames === 'apple'
        ? tr('lockAppEnablePasscode')
        : PENDING_COPY.appLockSetScreenLock
    case 'failed':
      return tr('authenticateFailed')
  }
}
