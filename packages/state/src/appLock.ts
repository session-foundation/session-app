/**
 * How long the app may be out of the foreground before app lock asks again, in seconds. Legacy
 * iOS's list, which it defines and never offers; 0, Immediately, is what both legacy clients do.
 */
export const APP_LOCK_TIMEOUTS_SEC = [0, 60, 300, 900, 1800, 3600] as const

export interface AppLockSettings {
  enabled: boolean
  /** One of `APP_LOCK_TIMEOUTS_SEC`. */
  timeoutSec: number
}

export const APP_LOCK_OFF: AppLockSettings = { enabled: false, timeoutSec: 0 }

/** Stored per device, as legacy keeps its own: a lock is about this phone, not the account. */
export const APP_LOCK_PREFS = {
  enabled: 'appLock.enabled',
  timeoutSec: 'appLock.timeoutSec',
} as const

/** The stored settings; anything unrecognised reads as off, or as Immediately. */
export function parseAppLock(
  enabled: string | undefined,
  timeoutSec: string | undefined,
): AppLockSettings {
  const timeout = Number(timeoutSec)
  return {
    enabled: enabled === 'on',
    timeoutSec: APP_LOCK_TIMEOUTS_SEC.find((choice) => choice === timeout) ?? 0,
  }
}

/**
 * Whether coming back to the app after leaving it at `leftAtMs` locks it.
 *
 * A clock that went backwards locks too, as legacy iOS locks on any change of the system clock:
 * otherwise winding the clock back would make any absence look short.
 */
export function locksOnReturn(
  settings: AppLockSettings,
  leftAtMs: number | null,
  nowMs: number,
): boolean {
  if (!settings.enabled || leftAtMs === null) return false
  const awayMs = nowMs - leftAtMs
  return awayMs < 0 || awayMs >= settings.timeoutSec * 1000
}
