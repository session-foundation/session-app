import { ELEMENT } from '@session/test-ids'

import {
  SecureAccountBanner,
  type SecureAccountBannerProps,
  type SecureAccountControl,
  type SecureAccountStepState,
} from '../../SecureAccountBanner'
import { defineStory } from '../story'
import { noop } from './shared'

const ID = ELEMENT.secureAccount

/** The catalogue's English, which `ui` cannot import. */
const COPY = {
  title: 'Secure your account',
  recoveryStep: 'Save your recovery password',
  appPasswordStep: 'Set an app password',
  recoveryDescription:
    "If you lose this device and haven't saved your recovery password, your account is gone for good. Saving it takes a minute.",
  saveRecoveryFirst: "Save your recovery password first: a forgotten app password can't be reset.",
  keychainDescription:
    "Your messages on this computer are locked with your system's keychain. A password adds a lock only you know, asked for each time Session starts.",
  filesOnlyDescription:
    "Your messages on this computer are locked with your system's keychain, which stops someone with a copy of your files but not other apps or malware on this computer. A password adds a lock only you know.",
  skipTitle: 'Continue without a password?',
  skipRemind:
    "We'll remind you once more in 30 days. You can set a password at any time in Settings → Privacy.",
  skipNoRemind:
    "We won't remind you again. You can set a password at any time in Settings → Privacy.",
} as const

function control(label: string, testID: SecureAccountControl['testID']): SecureAccountControl {
  return { label, onPress: noop, testID }
}

function steps(recovery: SecureAccountStepState, appPassword?: SecureAccountStepState) {
  const recoveryRow = {
    label: COPY.recoveryStep,
    state: recovery,
    testID: ID.step('recovery-password'),
  }
  if (appPassword === undefined) return [recoveryRow]
  return [
    recoveryRow,
    { label: COPY.appPasswordStep, state: appPassword, testID: ID.step('app-password') },
  ]
}

const VIEW = control('View Recovery Password', ID.viewRecoveryPassword)
const SET = control('Set Password', ID.setPassword)
const NEXT = control('Next', ID.next)
const PREVIOUS = control('Back', ID.previous)
const CLOSE = control('Close', ID.close)

export const secureAccountBanner = defineStory<SecureAccountBannerProps>({
  component: 'secureAccountBanner',
  story: 'pages',
  width: 360,
  sensitive: { accent: true, rtl: true, responsive: true },
  variants: {
    /** Every platform today, and mobile for good: the recovery password step on its own. */
    recoveryOnly: {
      title: COPY.title,
      progress: null,
      steps: steps('current'),
      descriptions: [COPY.recoveryDescription],
      action: VIEW,
      testID: ID.banner,
    },
    recoveryPage: {
      title: COPY.title,
      progress: 0,
      steps: steps('current', 'todo'),
      descriptions: [COPY.recoveryDescription],
      action: VIEW,
      next: NEXT,
      testID: ID.banner,
    },
    appPasswordBeforeRecovery: {
      title: COPY.title,
      progress: 0,
      steps: steps('warning', 'current'),
      descriptions: [COPY.filesOnlyDescription, COPY.saveRecoveryFirst],
      action: SET,
      previous: PREVIOUS,
      close: CLOSE,
      testID: ID.banner,
    },
    appPasswordAfterRecovery: {
      title: COPY.title,
      progress: 0.5,
      steps: steps('done', 'current'),
      descriptions: [COPY.keychainDescription],
      action: SET,
      close: CLOSE,
      testID: ID.banner,
    },
    recoveryPageWithPasswordSet: {
      title: COPY.title,
      progress: 0.5,
      steps: steps('current', 'done'),
      descriptions: [COPY.recoveryDescription],
      action: VIEW,
      testID: ID.banner,
    },
    skipFirst: {
      title: COPY.skipTitle,
      confirm: {
        description: COPY.skipRemind,
        accept: control('Set Password', ID.skipSetPassword),
        dismiss: control('Remind Me Later', ID.skipSnooze),
      },
      testID: ID.banner,
    },
    skipLast: {
      title: COPY.skipTitle,
      confirm: {
        description: COPY.skipNoRemind,
        accept: control('Set Password', ID.skipSetPassword),
        dismiss: control("Don't Remind Me", ID.skipSnooze),
      },
      testID: ID.banner,
    },
  },
  render: (props) => <SecureAccountBanner {...props} />,
})
