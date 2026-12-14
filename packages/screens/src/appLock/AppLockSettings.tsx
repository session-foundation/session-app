import { appLog, requirePorts, type AppLockPort } from '@session/app'
import { PENDING_COPY, tr } from '@session/localization'
import {
  APP_LOCK_TIMEOUTS_SEC,
  useAppLock,
  useSessionActions,
  type AppLockSettings,
} from '@session/state'
import { ELEMENT } from '@session/test-ids'
import {
  Button,
  RadioIndicator,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  Switch,
  Text,
  useModals,
  YStack,
  type Modals,
} from '@session/ui'
import { useEffect, useState } from 'react'

import { useConfirmOwner } from '../confirmOwner'

const ID = ELEMENT.appLock

export interface AppLockSectionProps {
  settings: AppLockSettings
  unlockNames: 'apple' | 'android'
  /** Off and nothing to turn on: Android greys the toggle while the device has no screen lock. */
  unavailable?: boolean | undefined
  onToggle: (enabled: boolean) => void
  onTimeout: () => void
}

/** Screen Security on the Privacy page: the Lock App toggle, and with it on, how soon it locks. */
export function AppLockSection({
  settings,
  unlockNames,
  unavailable = false,
  onToggle,
  onTimeout,
}: AppLockSectionProps) {
  return (
    <YStack>
      <SettingsSection label={tr('screenSecurity')} />
      <SettingsGroup>
        <SettingsRow
          label={tr('lockApp')}
          subtitle={tr(unlockNames === 'apple' ? 'lockAppDescriptionIos' : 'lockAppDescription')}
          trailing={
            <Switch
              value={settings.enabled}
              disabled={unavailable && !settings.enabled}
              onValueChange={onToggle}
              accessibilityLabel={tr('lockApp')}
              testID={ID.toggleSwitch}
            />
          }
          testID={ID.toggle}
        />
        {settings.enabled ? (
          <SettingsRow
            label={PENDING_COPY.appLockTimeout}
            subtitle={PENDING_COPY.appLockTimeoutChoice(settings.timeoutSec)}
            leadsTo="screen"
            onPress={onTimeout}
            testID={ID.timeout}
          />
        ) : null}
      </SettingsGroup>
    </YStack>
  )
}

/** How soon the lock asks again, as radio rows: the Lock After child screen. */
export function AppLockTimeoutChoice({
  selected,
  onSelect,
}: {
  selected: number
  onSelect: (timeoutSec: number) => void
}) {
  return (
    <YStack padding="$md">
      <SettingsGroup>
        {APP_LOCK_TIMEOUTS_SEC.map((choice) => (
          <SettingsRow
            key={choice}
            label={PENDING_COPY.appLockTimeoutChoice(choice)}
            trailing={<RadioIndicator selected={choice === selected} />}
            checked={choice === selected}
            onPress={() => onSelect(choice)}
            testID={ID.timeoutChoice(choice)}
          />
        ))}
      </SettingsGroup>
    </YStack>
  )
}

/**
 * Nothing to unlock with: the device has no passcode. The toggle stays off. Legacy iOS's alert;
 * its words name iOS Settings, so Android has its own.
 */
function sayNoPasscode(modals: Modals, unlockNames: AppLockPort['unlockNames']): void {
  const id = modals.present({
    kind: 'alert',
    testID: ID.noPasscode,
    initial: {
      title: tr('lockApp'),
      render: () => (
        <Text size="$body" textAlign="center">
          {unlockNames === 'apple'
            ? tr('lockAppEnablePasscode')
            : PENDING_COPY.appLockSetScreenLock}
        </Text>
      ),
      footer: () => (
        <Button
          variant="ghost"
          fill
          borderRadius="$none"
          testID={ID.noPasscodeOk}
          onPress={() => {
            modals.dismiss(id)
          }}
        >
          {tr('okay')}
        </Button>
      ),
    },
  })
}

/**
 * Screen Security, wired: the stored settings, the device's passcode check and Lock After.
 *
 * Turning the lock on with no passcode to unlock with: iOS says so in an alert, as legacy iOS does,
 * and Android greys the toggle, as legacy Android does. The check runs again whenever the window
 * comes back to the front, since a passcode is set in the device's settings.
 */
export function AppLockSettingsGroup({ port }: { port: AppLockPort }) {
  const modals = useModals()
  const actions = useSessionActions()
  const settings = useAppLock()
  const confirmOwner = useConfirmOwner()
  const [available, setAvailable] = useState(true)

  useEffect(() => {
    if (port.unlockNames !== 'android') return
    let live = true
    const check = () => {
      void port.available().then(
        (answer) => {
          if (live) setAvailable(answer)
        },
        () => undefined,
      )
    }
    check()
    const stop = requirePorts().window.onFocusChange((focused) => {
      if (focused) check()
    })
    return () => {
      live = false
      stop()
    }
  }, [port])

  const toggle = (enabled: boolean) => {
    if (!enabled) {
      // Turning it off weakens it, as removing the desktop password does, which asks for the
      // password: whoever has the unlocked app in hand must also be able to open the lock.
      void confirmOwner('turnOffAppLock').then((confirmed) =>
        confirmed ? actions.setAppLockEnabled(false) : undefined,
      )
      return
    }
    void port.available().then(
      (available) => {
        if (available) return actions.setAppLockEnabled(true)
        sayNoPasscode(modals, port.unlockNames)
        return undefined
      },
      (error: unknown) => {
        appLog.warn('app lock', 'could not ask whether the device has a passcode', {
          error: error instanceof Error ? error.message : String(error),
        })
        sayNoPasscode(modals, port.unlockNames)
      },
    )
  }

  return (
    <AppLockSection
      settings={settings}
      unlockNames={port.unlockNames}
      unavailable={!available}
      onToggle={toggle}
      onTimeout={() => {
        modals.push({
          title: PENDING_COPY.appLockTimeout,
          render: () => <AppLockTimeoutPage />,
        })
      }}
    />
  )
}

/** Lock After, reading the store so a choice redraws its radio in place. */
function AppLockTimeoutPage() {
  const actions = useSessionActions()
  const settings = useAppLock()
  return (
    <AppLockTimeoutChoice
      selected={settings.timeoutSec}
      onSelect={(timeoutSec) => {
        void actions.setAppLockTimeout(timeoutSec)
      }}
    />
  )
}
