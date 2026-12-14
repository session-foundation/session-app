import {
  appLog,
  isAppLockHeld,
  requirePorts,
  type AppLockFailure,
  type AppLockPort,
} from '@session/app'
import { tr } from '@session/localization'
import { useAppLocked, useSessionActions } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import {
  BRAND_GREEN,
  LAUNCH_MARK_HEIGHT,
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
 * iOS Settings, so Android says the authentication could not be reached instead.
 */
function failureCopy(failure: AppLockFailure, unlockNames: AppLockPort['unlockNames']) {
  switch (failure) {
    case 'lockout':
      return tr('authenticateFailedTooManyAttempts')
    case 'notAvailable':
      return tr(unlockNames === 'apple' ? 'lockAppEnablePasscode' : 'authenticateNotAccessed')
    case 'failed':
      return tr('authenticateFailed')
  }
}

interface AppLockViewProps {
  onUnlock: () => void
  /** While the system prompt is up: the button waits for it. */
  prompting: boolean
  failure: AppLockFailure | null
  unlockNames: AppLockPort['unlockNames']
}

/** The lock screen as drawn: legacy iOS's, the mark and Tap to Unlock. */
export function AppLockView({ onUnlock, prompting, failure, unlockNames }: AppLockViewProps) {
  return (
    <Screen padded testID={ID.screen}>
      <YStack flex={1} alignItems="center" justifyContent="center" gap="$xl">
        <SessionBrand size={LAUNCH_MARK_HEIGHT} color={BRAND_GREEN} />
        <YStack gap="$sm" width="100%" maxWidth={348} alignItems="center">
          <TextButton
            label={['lockAppUnlock']}
            variant="outlineAccent"
            disabled={prompting}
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
    </Screen>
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
  const [prompting, setPrompting] = useState(false)
  const [failure, setFailure] = useState<AppLockFailure | null>(null)
  const [focused, setFocused] = useState(() => requirePorts().window.isFocused())
  /** Counts returns from the background, each of which asks again even with focus unchanged. */
  const [returns, setReturns] = useState(0)
  /** A cancel since the app was last in the background: no prompt until the button is pressed. */
  const declined = useRef(false)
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
          setFailure(null)
          actions.appLeftForeground(Date.now())
        } else {
          actions.appReturnedToForeground(Date.now())
          setReturns((count) => count + 1)
        }
      }),
    [actions, port],
  )

  useEffect(() => requirePorts().window.onFocusChange(setFocused), [])

  const prompt = () => {
    if (promptingRef.current) return
    promptingRef.current = true
    setPrompting(true)
    setFailure(null)
    void port
      .authenticate(tr('authenticateToOpen'))
      .then(async (result) => {
        if (result.outcome === 'unlocked') {
          appLog.info('app lock', 'unlocked')
          actions.unlockApp()
          return
        }
        if (result.outcome === 'cancelled') {
          declined.current = true
          return
        }
        appLog.warn('app lock', 'the prompt failed', { failure: result.failure })
        // With no passcode left on the device there is nothing to ask for, and a lock nobody can
        // open would shut its owner out for good: it turns itself off, as legacy Android's does.
        if (result.failure === 'notAvailable' && !(await port.available())) {
          await actions.setAppLockEnabled(false)
          return
        }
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
        setPrompting(false)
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
          prompt()
        }}
        prompting={prompting}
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
