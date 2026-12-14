import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'
import { SettingsGroup, SettingsRow, SettingsSection, useModals, YStack } from '@session/ui'

import { useAppPasswordStatus } from './appPasswordStatus'
import { PasswordPage, type PasswordAction } from './PasswordPage'

const ID = ELEMENT.appPassword

/** Each row's title and the line under it. */
const ROWS = {
  set: { label: 'passwordSet', subtitle: 'passwordSetShortDescription' },
  change: { label: 'passwordChange', subtitle: 'passwordChangeShortDescription' },
  remove: { label: 'passwordRemove', subtitle: 'passwordRemoveShortDescription' },
} as const

/**
 * Privacy, as far as it is built: the desktop app password. A child screen; the settings modal
 * supplies the chrome. Opened only where there is an app password.
 *
 * TODO: the rest of the shipping clients' privacy rows -- read receipts, typing indicators, link
 * previews, community message requests -- come with this page's own work.
 */
export function PrivacyPage() {
  const modals = useModals()
  const status = useAppPasswordStatus()
  const actions: readonly PasswordAction[] =
    status === null ? [] : status.set ? ['change', 'remove'] : ['set']

  return (
    <YStack padding="$md" gap="$lg">
      <YStack>
        <SettingsSection label={tr('passwords')} />
        <SettingsGroup>
          {actions.map((action) => (
            <SettingsRow
              key={action}
              label={tr(ROWS[action].label)}
              subtitle={tr(ROWS[action].subtitle)}
              destructive={action === 'remove'}
              leadsTo="screen"
              testID={ID[action]}
              onPress={() => {
                modals.push({
                  title: tr(ROWS[action].label),
                  render: () => (
                    <PasswordPage
                      action={action}
                      onDone={() => {
                        modals.pop()
                      }}
                    />
                  ),
                })
              }}
            />
          ))}
        </SettingsGroup>
      </YStack>
    </YStack>
  )
}
