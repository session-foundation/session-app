import { appLog, type AppLockPort } from '@session/app'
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

const ID = ELEMENT.appLock

export interface AppLockSectionProps {
  settings: AppLockSettings
  unlockNames: 'apple' | 'android'
  onToggle: (enabled: boolean) => void
  onTimeout: () => void
}

/** Screen Security on the Privacy page: the Lock App toggle, and with it on, how soon it locks. */
export function AppLockSection({
  settings,
  unlockNames,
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
 * its words name iOS Settings, so Android says the authentication could not be reached instead.
 */
function sayNoPasscode(modals: Modals, unlockNames: AppLockPort['unlockNames']): void {
  const id = modals.present({
    kind: 'alert',
    testID: ID.noPasscode,
    initial: {
      title: tr('lockApp'),
      render: () => (
        <Text size="$body" textAlign="center">
          {tr(unlockNames === 'apple' ? 'lockAppEnablePasscode' : 'authenticateNotAccessed')}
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

/** Screen Security, wired: the stored settings, the device's passcode check and Lock After. */
export function AppLockSettingsGroup({ port }: { port: AppLockPort }) {
  const modals = useModals()
  const actions = useSessionActions()
  const settings = useAppLock()

  const toggle = (enabled: boolean) => {
    if (!enabled) {
      void actions.setAppLockEnabled(false)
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
