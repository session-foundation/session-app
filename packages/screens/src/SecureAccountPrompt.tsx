import type { DatabaseKeyStorage } from '@session/basic-types'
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
import {
  SecureAccountBanner,
  useModals,
  type Modals,
  type SecureAccountStepState,
} from '@session/ui'
import { useState } from 'react'

import { useAppPasswordStatus } from './appPassword/appPasswordStatus'
import { PasswordPage } from './appPassword/PasswordPage'
import { useConfirmOwner } from './confirmOwner'
import { openRecoveryPassword } from './settings/RecoveryPasswordPage'

const ID = ELEMENT.secureAccount

/** An app password, on a platform that offers one. */
interface AppPasswordOffer {
  set: boolean
  /** Read again after a password is removed, which seals a new key. */
  keyStorage: DatabaseKeyStorage
  /** Opens the set-password page; back and finishing there return to the inbox. */
  openSetPassword: () => void
}

/**
 * The app password this platform offers, or null: desktop's, and none on the phones, where a push
 * extension opens the database with nobody there to type a password. Null too until main has said
 * whether one is set.
 */
function useAppPasswordOffer(modals: Modals): AppPasswordOffer | null {
  const status = useAppPasswordStatus()
  if (status === null) return null
  return {
    ...status,
    openSetPassword: () => {
      // A modal of its own rather than a page of Settings, so finishing returns to the inbox.
      const id = modals.present({
        initial: {
          title: tr('passwordSet'),
          render: () => (
            <PasswordPage
              action="set"
              onDone={() => {
                modals.dismiss(id)
              }}
            />
          ),
        },
      })
    },
  }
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
  const actions = useSessionActions()
  const modals = useModals()
  const confirmOwner = useConfirmOwner()
  const offer = useAppPasswordOffer(modals)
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
                openRecoveryPassword(modals, actions, confirmOwner, 'present')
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
