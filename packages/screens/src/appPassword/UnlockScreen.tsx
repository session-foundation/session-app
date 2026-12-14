import { appLog, requirePorts } from '@session/app'
import { tr } from '@session/localization'
import { useSessionActions } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { Screen, Text, useModals, YStack } from '@session/ui'
import { useState } from 'react'

import { confirmClearDevice } from '../confirmClearDevice'
import { TextButton } from '../TextButton'
import { refreshAppPasswordStatus } from './appPasswordStatus'
import { PasswordField } from './PasswordField'

const ID = ELEMENT.unlock

/** Wrong tries before Clear Device is offered, as on the desktop client. */
const MAX_UNLOCK_TRIES = 3

const CLEAR_IDS = {
  dialog: ID.confirmClear,
  confirm: ID.confirmClearButton,
  cancel: ID.cancelClear,
}

interface UnlockViewProps {
  password: string
  onPasswordChange: (password: string) => void
  onSubmit: () => void
  /** While main derives the key and opens the database: a second or so of Argon2id. */
  busy: boolean
  wrongTries: number
  error: string | null
  onClear: () => void
  /** Off in the catalog, where every cell would compete for the one focus. */
  autoFocus?: boolean | undefined
}

/** The screen as it draws its state, for the catalog to show each one. */
export function UnlockView({
  password,
  onPasswordChange,
  onSubmit,
  busy,
  wrongTries,
  error,
  onClear,
  autoFocus = true,
}: UnlockViewProps) {
  const offerClear = wrongTries >= MAX_UNLOCK_TRIES
  return (
    <Screen padded testID={ID.screen}>
      <YStack flex={1} alignItems="center" justifyContent="center" gap="$xl">
        <YStack maxWidth={420} gap="$md" alignItems="center">
          <Text size="$titleLarge" weight="bold" textAlign="center">
            {tr('passwordEnter')}
          </Text>
          <Text textAlign="center" tone="secondary">
            {tr('enterPasswordDescription')}
          </Text>
        </YStack>

        <YStack gap="$sm" width="100%" maxWidth={348}>
          <PasswordField
            value={password}
            onChangeText={onPasswordChange}
            onSubmit={onSubmit}
            placeholder={tr('password')}
            error={error}
            disabled={busy}
            autoFocus={autoFocus}
            reserveErrorSpace
            testID={ID.input}
            revealTestID={ID.reveal}
            errorTestID={ID.error}
          />
          <TextButton
            label={[offerClear ? 'tryAgain' : 'done']}
            variant="outlineAccent"
            loading={busy}
            disabled={password.length === 0}
            testID={ID.submit}
            onPress={onSubmit}
          />
          {/* Only after the third wrong try: for somebody who has forgotten the password, the
              database is lost either way, and Clear Device is how to start again. */}
          {offerClear ? (
            <TextButton
              label={['clearDevice']}
              variant="danger"
              disabled={busy}
              testID={ID.clear}
              onPress={onClear}
            />
          ) : null}
        </YStack>
      </YStack>
    </Screen>
  )
}

/**
 * The desktop app password, asked for before the app can start: its key opens the database, so
 * until it is typed there is nothing to read. Drawn in the default theme for the same reason --
 * the theme is a preference in that database.
 *
 * Main checks the password by opening the database with it; a wrong one opens nothing. After
 * three, Clear Device is offered, which deletes the database with its password and goes to
 * onboarding.
 */
export function UnlockScreen() {
  const actions = useSessionActions()
  const modals = useModals()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrongTries, setWrongTries] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    const port = requirePorts().appPassword
    if (busy || password.length === 0 || port === null) return
    setBusy(true)
    port
      .unlock(password)
      .then(async (opened) => {
        if (opened) {
          appLog.info('unlock', 'the database is open')
          await actions.start()
          return
        }
        appLog.warn('unlock', 'a wrong password', { tries: wrongTries + 1 })
        setWrongTries((tries) => tries + 1)
        setError(tr('passwordIncorrect'))
      })
      .catch((reason: unknown) => {
        appLog.error('unlock', 'could not open the database', {
          reason: reason instanceof Error ? reason.message : String(reason),
        })
        setError(tr('passwordIncorrect'))
      })
      .finally(() => {
        setBusy(false)
      })
  }

  return (
    <UnlockView
      password={password}
      onPasswordChange={(next) => {
        setPassword(next)
        // So the same refusal latches again on the next wrong try.
        setError(null)
      }}
      onSubmit={submit}
      busy={busy}
      wrongTries={wrongTries}
      error={error}
      onClear={() => {
        appLog.critical('unlock', 'pressed clear device')
        confirmClearDevice(modals, {
          ids: CLEAR_IDS,
          log: (control) => {
            appLog.critical('unlock', `pressed ${control}`)
          },
          // Main deletes the database with its password and opens a new one; the store starts
          // again on it, which is onboarding.
          clear: () => actions.clearDeviceData().then(refreshAppPasswordStatus),
        })
      }}
    />
  )
}
