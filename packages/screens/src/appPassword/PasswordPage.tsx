import { appLog, requirePorts } from '@session/app'
import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'
import { Icon, SettingsSection, Text, useToast, XStack, YStack } from '@session/ui'
import { useState } from 'react'

import { TextButton } from '../TextButton'
import {
  PASSWORD_LENGTH,
  passwordProblem,
  refreshAppPasswordStatus,
  type PasswordProblem,
} from './appPasswordStatus'
import { PasswordField } from './PasswordField'

const ID = ELEMENT.appPassword

export type PasswordAction = 'set' | 'change' | 'remove'

/** Each action's words, all the desktop client's. */
const COPY = {
  set: {
    title: 'passwordSet',
    description: 'setPasswordModalDescription',
    done: 'passwordSetDescriptionToast',
    failed: 'passwordFailed',
  },
  change: {
    title: 'passwordChange',
    description: 'changePasswordModalDescription',
    done: 'passwordChangedDescriptionToast',
    failed: 'changePasswordFail',
  },
  remove: {
    title: 'passwordRemove',
    description: 'removePasswordModalDescription',
    done: 'passwordRemovedDescriptionToast',
    failed: 'removePasswordFail',
  },
} as const

/** The fields each action asks for, in order, by their placeholder. */
const FIELDS = {
  set: ['passwordCreate', 'passwordConfirm'],
  change: ['currentPassword', 'newPassword', 'passwordConfirm'],
  remove: ['currentPassword'],
} as const

function problemCopy(problem: PasswordProblem): string {
  return problem === 'length'
    ? tr('passwordErrorLength', {
        min: String(PASSWORD_LENGTH.min),
        max: String(PASSWORD_LENGTH.max),
      })
    : tr('passwordError')
}

/** The strength criteria, which advise and never refuse: the desktop client's five. */
const CRITERIA = [
  ['passwordStrengthCharLength', (password: string) => password.length > 12],
  ['passwordStrengthIncludeNumber', (password: string) => /[0-9]/.test(password)],
  [
    'passwordStrengthIncludesSymbol',
    (password: string) => /[!@#$%^&*(),.?":{}|<>_\-\\[\]`~;'/+=]/.test(password),
  ],
  ['passwordStrengthIncludesUppercase', (password: string) => /[A-Z]/.test(password)],
  ['passwordStrengthIncludesLowercase', (password: string) => /[a-z]/.test(password)],
] as const

function Strength({ password }: { password: string }) {
  return (
    <YStack gap="$sm">
      <SettingsSection
        label={tr('passwordStrengthIndicator')}
        description={tr('passwordStrengthIndicatorDescription')}
      />
      {CRITERIA.map(([token, met]) => (
        <XStack key={token} gap="$sm" alignItems="center">
          <Icon
            name={met(password) ? 'circleCheck' : 'x'}
            size="sm"
            color={met(password) ? '$primaryColor' : '$dangerColor'}
          />
          <Text size="$label">{tr(token)}</Text>
        </XStack>
      ))}
    </YStack>
  )
}

/** Which field a refusal belongs under, and what it says. */
interface Refusal {
  field: number
  message: string
}

/**
 * What is wrong with the typed fields before main is asked anything, or null: a new password that
 * breaks the rules, or a confirmation that does not match it.
 */
function localRefusal(action: PasswordAction, values: readonly string[]): Refusal | null {
  const next = action === 'change' ? 1 : action === 'set' ? 0 : null
  if (next === null) return null
  const problem = passwordProblem(values[next] ?? '')
  if (problem !== null) return { field: next, message: problemCopy(problem) }
  if (values[next] !== values[next + 1])
    return { field: next + 1, message: tr('passwordErrorMatch') }
  return null
}

interface PasswordPageProps {
  action: PasswordAction
  /** Where finishing goes: back to the privacy page, or from the banner to the inbox. */
  onDone: () => void
  /** Off in the catalog, where every cell would compete for the one focus. */
  autoFocus?: boolean | undefined
}

/**
 * Sets, changes or removes the desktop app password.
 *
 * Each closes the database, rekeys it and opens it again on the new key while the app stays where
 * it is: the button spins meanwhile, and anything else the app asks for waits. A wrong current
 * password is checked before anything closes.
 */
export function PasswordPage({ action, onDone, autoFocus = true }: PasswordPageProps) {
  const toasts = useToast()
  const fields = FIELDS[action]
  const [values, setValues] = useState<readonly string[]>(() => fields.map(() => ''))
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [busy, setBusy] = useState(false)

  const complete = values.every((value) => value.length > 0)

  const run = async (): Promise<boolean> => {
    const port = requirePorts().appPassword
    if (port === null) return false
    const [first = '', second = ''] = values
    switch (action) {
      case 'set':
        await port.set(first)
        return true
      case 'change':
        return port.change(first, second)
      case 'remove':
        return port.remove(first)
    }
  }

  const submit = () => {
    if (busy || !complete) return
    const local = localRefusal(action, values)
    if (local !== null) {
      setRefusal(local)
      return
    }
    setBusy(true)
    run()
      .then((accepted) => {
        if (!accepted) {
          setRefusal({
            field: 0,
            message: tr(action === 'change' ? 'passwordCurrentIncorrect' : 'passwordIncorrect'),
          })
          return
        }
        appLog.info('app password', `${action} done`)
        toasts.show(tr(COPY[action].done), { id: 'app-password' })
        onDone()
      })
      .catch((reason: unknown) => {
        appLog.error('app password', `${action} failed`, {
          reason: reason instanceof Error ? reason.message : String(reason),
        })
        toasts.show(tr(COPY[action].failed), { id: 'app-password' })
      })
      .finally(() => {
        setBusy(false)
        void refreshAppPasswordStatus().catch(() => undefined)
      })
  }

  return (
    <YStack padding="$md" gap="$lg" testID={ID.page}>
      <YStack gap="$md">
        <SettingsSection
          label={tr(COPY[action].title)}
          description={tr(COPY[action].description)}
        />
        {fields.map((placeholder, index) => (
          <PasswordField
            key={placeholder}
            value={values[index] ?? ''}
            onChangeText={(next) => {
              setValues((was) => was.map((value, at) => (at === index ? next : value)))
              if (refusal?.field === index) setRefusal(null)
            }}
            onSubmit={submit}
            placeholder={tr(placeholder)}
            error={refusal?.field === index ? refusal.message : null}
            disabled={busy}
            autoFocus={autoFocus && index === 0}
            reserveErrorSpace={false}
            testID={ID.field(index)}
            revealTestID={ID.reveal(index)}
            errorTestID={ID.error(index)}
          />
        ))}
      </YStack>
      {/* Before the password is set, not after: the only way past a forgotten one is to lose this
          device's messages. */}
      {action === 'set' ? (
        <Text size="$label" tone="danger" testID={ID.forgetWarning}>
          {tr('passwordForgetWarning')}
        </Text>
      ) : null}
      {action === 'remove' ? null : (
        <Strength password={values[action === 'change' ? 1 : 0] ?? ''} />
      )}
      <TextButton
        label={[COPY[action].title]}
        variant={action === 'remove' ? 'danger' : 'outlineAccent'}
        loading={busy}
        disabled={!complete}
        testID={ID.submit}
        onPress={submit}
      />
    </YStack>
  )
}
