import {
  appLog,
  isAppLockHeld,
  requirePorts,
  type AppLockFailure,
  type AppLockPort,
} from '@session/app'
import { PENDING_COPY, tr } from '@session/localization'
import { useAppLocked, useSessionActions } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import {
  BRAND_GREEN,
  LAUNCH_MARK_HEIGHT,
  LaunchTheme,
  ModalCover,
  Screen,
  SessionBrand,
  Text,
  YStack,
} from '@session/ui'
import { useEffect, useRef, useState } from 'react'

import { TextButton } from '../TextButton'

const ID = ELEMENT.appLock

/**
 * What the screen says about a prompt that failed: legacy iOS's messages. The no-passcode one names
 * iOS Settings, so Android has its own.
 */
function failureCopy(failure: AppLockFailure, unlockNames: AppLockPort['unlockNames']) {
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

interface AppLockViewProps {
  onUnlock: () => void
  /**
   * Whether Tap to Unlock is drawn: after a cancel or a failure. Before then the lock may yet open
   * by itself, on a return inside the timeout, or the prompt is up over it.
   */
  offered: boolean
  failure: AppLockFailure | null
  unlockNames: AppLockPort['unlockNames']
}

/**
 * The lock screen as drawn: legacy iOS's, the mark and Tap to Unlock.
 *
 * Until it offers the button it is the launch screen, which iOS also shows in the app switcher:
 * the mark, at the launch screen's size and place, in its colours. A return inside the timeout,
 * locked as the app left and opened again as it comes back, then shows nothing change. The button
 * goes below the mark rather than beside it in a column, so offering it does not move the mark.
 */
export function AppLockView({ onUnlock, offered, failure, unlockNames }: AppLockViewProps) {
  return (
    <LaunchTheme>
      {/* No safe-area edges: the native launch screen centres the mark on the whole screen. */}
      <Screen testID={ID.screen} edges={[]}>
        <YStack flex={1} position="relative">
          <YStack flex={1} alignItems="center" justifyContent="center">
            <SessionBrand size={LAUNCH_MARK_HEIGHT} color={BRAND_GREEN} />
          </YStack>
          {offered ? (
            <YStack
              position="absolute"
              top="50%"
              left={0}
              right={0}
              marginTop={LAUNCH_MARK_HEIGHT / 2}
              paddingTop="$xl"
              paddingHorizontal="$lg"
              alignItems="center"
            >
              <YStack gap="$sm" width="100%" maxWidth={348} alignItems="center">
                <TextButton
                  label={['lockAppUnlock']}
                  variant="outlineAccent"
                  testID={ID.unlock}
                  onPress={onUnlock}
                />
                {failure === null ? null : (
                  <Text tone="danger" size="$label" textAlign="center" testID={ID.failure}>
                    {failureCopy(failure, unlockNames)}
                  </Text>
                )}
              </YStack>
            </YStack>
          ) : null}
        </YStack>
      </Screen>
    </LaunchTheme>
  )
}

/**
 * Keeps the lock's clock and draws the lock over everything while it is shut.
 *
 * Going to the background and coming back go to the store, except while the app is on an errand
 * of its own (`holdAppLock`). The system prompt comes up by itself whenever the window is in front
 * and the lock is shut, as on legacy iOS, but not again after a cancel until the app has been to
 * the background: a cancel leaves the screen and its button.
 *
 * In the modal stack's cover, so it is over the settings sheet and whatever else was open, which
 * stay as they were behind it.
 */
function AppLockWatch({ port }: { port: AppLockPort }) {
  const actions = useSessionActions()
  const locked = useAppLocked()
  const [failure, setFailure] = useState<AppLockFailure | null>(null)
  const [focused, setFocused] = useState(() => requirePorts().window.isFocused())
  /** Counts returns from the background, each of which asks again even with focus unchanged. */
  const [returns, setReturns] = useState(0)
  /** A cancel since the app was last in the background: no prompt until the button is pressed. */
  const declined = useRef(false)
  /** The same, drawn: the button shows once there is something to press it for. */
  const [offered, setOffered] = useState(false)
  const promptingRef = useRef(false)
  /** No prompt from the background: it would be cancelled, or show over another app. */
  const inBackground = useRef(false)

  useEffect(
    () =>
      port.onBackgroundChange((background) => {
        if (isAppLockHeld()) return
        inBackground.current = background
        if (background) {
          declined.current = false
          setOffered(false)
          setFailure(null)
          actions.appLeftForeground(port.clockMs())
        } else {
          actions.appReturnedToForeground(port.clockMs())
          setReturns((count) => count + 1)
        }
      }),
    [actions, port],
  )

  useEffect(() => requirePorts().window.onFocusChange(setFocused), [])

  const prompt = () => {
    if (promptingRef.current) return
    promptingRef.current = true
    setFailure(null)
    void port
      .authenticate(tr('authenticateToOpen'))
      .then((result) => {
        if (result.outcome === 'unlocked') {
          appLog.info('app lock', 'unlocked')
          actions.unlockApp()
          return
        }
        if (result.outcome === 'cancelled') {
          declined.current = true
          setOffered(true)
          return
        }
        appLog.warn('app lock', 'the prompt failed', { failure: result.failure })
        // With no passcode left on the device it stays locked and says so, as legacy iOS does,
        // rather than turning itself off as legacy Android does: removing the passcode took the
        // passcode, so neither is the safer, and this keeps the lock its owner chose. Setting a
        // passcode again opens it: coming back from the device's settings asks again.
        setFailure(result.failure)
      })
      .catch((error: unknown) => {
        appLog.warn('app lock', 'the prompt could not be shown', {
          error: error instanceof Error ? error.message : String(error),
        })
        setFailure('failed')
      })
      .finally(() => {
        promptingRef.current = false
      })
  }

  useEffect(() => {
    if (locked && focused && !declined.current && !inBackground.current) prompt()
  }, [locked, focused, returns])

  return (
    <ModalCover open={locked}>
      <AppLockView
        onUnlock={() => {
          declined.current = false
          setOffered(false)
          prompt()
        }}
        offered={offered || failure !== null}
        failure={failure}
        unlockNames={port.unlockNames}
      />
    </ModalCover>
  )
}

/** App lock where the platform has one: the phones, tablets and the Mac's iPad build. */
export function AppLockGate() {
  const port = requirePorts().appLock
  return port === null ? null : <AppLockWatch port={port} />
}
