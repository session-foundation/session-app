import { tr } from '@session/localization'
import {
  isAppPasswordPending,
  isRecoveryPasswordDone,
  secureAccountPages,
  secureAccountProgressShare,
  useRecoveryPasswordHidden,
  useSecureAccountProgress,
  useSessionActions,
  type SecureAccountInputs,
  type SecureAccountPage,
} from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { SecureAccountBanner, useModals, type SecureAccountStepState } from '@session/ui'
import { useState } from 'react'

import { openRecoveryPassword } from './settings/RecoveryPasswordPage'

const ID = ELEMENT.secureAccount

/**
 * How the database key is kept while no app password is set, which decides what the app password
 * page says it adds:
 * - `unsealed`: in a file anything that reads this computer's files can read;
 * - `keychain`: sealed by a keychain that asks the user before another app reads it (macOS);
 * - `filesOnly`: sealed by a keychain any program running as the user can read (Windows' DPAPI,
 *   Linux's secret service), which only stops a copy of the files.
 */
type KeyStorage = 'unsealed' | 'keychain' | 'filesOnly'

/** An app password, on a platform that offers one. */
interface AppPasswordOffer {
  set: boolean
  /** Read again after a password is removed, which seals a new key. */
  keyStorage: KeyStorage
  /** Opens the set-password page; back and finishing there return to the inbox. */
  openSetPassword: () => void
}

/**
 * The app password this platform offers, or null. Null everywhere for now, which makes the prompt
 * the recovery password step on its own on every platform, as on legacy iOS and Android.
 */
function useAppPasswordOffer(): AppPasswordOffer | null {
  // TODO: there is no app password yet -- no set-password page, no lock screen, and no way for the
  // bridge to re-key the database. Return the platform's offer here once there is; mobile stays
  // null, since a push extension opens the database with nobody there to type a password.
  return null
}

const PASSWORD_DESCRIPTION = {
  unsealed: 'secureAccountPasswordDescription',
  keychain: 'secureAccountPasswordKeychainDescription',
  filesOnly: 'secureAccountPasswordFilesOnlyDescription',
} as const

function recoveryStepState(done: boolean, onRecoveryPage: boolean): SecureAccountStepState {
  if (done) return 'done'
  return onRecoveryPage ? 'current' : 'warning'
}

/**
 * The "Secure your account" banner, over the conversation list: save the recovery password, then
 * set an app password where there is one. It waits for a new account's 5th sent message (see
 * `secureAccount` in `@session/state`) and is gone once every step is done or put off.
 *
 * The recovery password step cannot be dismissed, only done. The app password step can be put off
 * from its close button: once for 30 days, then for good.
 */
export function SecureAccountPrompt() {
  const progress = useSecureAccountProgress()
  const recoveryPasswordHidden = useRecoveryPasswordHidden()
  const offer = useAppPasswordOffer()
  const actions = useSessionActions()
  const modals = useModals()
  const [chosenPage, setChosenPage] = useState<SecureAccountPage | null>(null)
  const [confirmingSkip, setConfirmingSkip] = useState(false)

  const inputs: SecureAccountInputs = {
    progress,
    recoveryPasswordHidden,
    appPassword: offer === null ? null : { set: offer.set },
    nowMs: Date.now(),
  }
  const pages = secureAccountPages(inputs)
  const page = pages.find((candidate) => candidate === chosenPage) ?? pages[0]
  if (page === undefined) return null

  const openSetPassword = (): void => {
    setConfirmingSkip(false)
    offer?.openSetPassword()
  }

  if (confirmingSkip) {
    const lastReminder = progress.appPasswordSnoozeCount >= 1
    return (
      <SecureAccountBanner
        title={tr('secureAccountSkipTitle')}
        confirm={{
          description: lastReminder
            ? tr('secureAccountSkipNoRemind')
            : tr('secureAccountSkipRemind'),
          accept: {
            label: tr('passwordSet'),
            onPress: openSetPassword,
            testID: ID.skipSetPassword,
          },
          dismiss: {
            label: lastReminder ? tr('dontRemindMe') : tr('remindMeLater'),
            onPress: () => {
              setConfirmingSkip(false)
              setChosenPage(null)
              // The banner goes back to how it was if the write fails, and asks again next time.
              actions.snoozeAppPasswordPrompt().catch(() => undefined)
            },
            testID: ID.skipSnooze,
          },
        }}
        testID={ID.banner}
      />
    )
  }

  const onRecoveryPage = page === 'recoveryPassword'
  const recoveryDone = isRecoveryPasswordDone(inputs)
  const recoveryStep = {
    label: tr('recoveryPasswordBannerTitle'),
    state: recoveryStepState(recoveryDone, onRecoveryPage),
    testID: ID.step('recovery-password'),
  }
  const steps =
    offer === null
      ? [recoveryStep]
      : [
          recoveryStep,
          {
            label: tr('secureAccountSetAppPassword'),
            state: (offer.set
              ? 'done'
              : onRecoveryPage
                ? 'todo'
                : 'current') as SecureAccountStepState,
            testID: ID.step('app-password'),
          },
        ]

  return (
    <SecureAccountBanner
      title={tr('secureAccountTitle')}
      progress={secureAccountProgressShare(inputs)}
      steps={steps}
      descriptions={
        onRecoveryPage || offer === null
          ? [tr('secureAccountRecoveryDescription')]
          : [
              tr(PASSWORD_DESCRIPTION[offer.keyStorage]),
              ...(recoveryDone ? [] : [tr('secureAccountSaveRecoveryFirst')]),
            ]
      }
      action={
        onRecoveryPage
          ? {
              label: tr('recoveryPasswordView'),
              onPress: () => {
                openRecoveryPassword(modals, actions, 'present')
              },
              testID: ID.viewRecoveryPassword,
            }
          : { label: tr('passwordSet'), onPress: openSetPassword, testID: ID.setPassword }
      }
      next={
        onRecoveryPage && isAppPasswordPending(inputs)
          ? { label: tr('next'), onPress: () => setChosenPage('appPassword'), testID: ID.next }
          : undefined
      }
      previous={
        !onRecoveryPage && !recoveryDone
          ? {
              label: tr('back'),
              onPress: () => setChosenPage('recoveryPassword'),
              testID: ID.previous,
            }
          : undefined
      }
      close={
        onRecoveryPage
          ? undefined
          : { label: tr('close'), onPress: () => setConfirmingSkip(true), testID: ID.close }
      }
      testID={ID.banner}
    />
  )
}
