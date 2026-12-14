import { tr } from '@session/localization'
import { PasswordPage, UnlockView } from '@session/screens'
import { YStack } from '@session/ui'
import { defineStory, type AnyStory } from '@session/ui/catalog'

/** A phone's width, where the title and the description wrap the most. */
const SCREEN_WIDTH = 390

/** Tall enough for the field, its message and both buttons. */
const SCREEN_HEIGHT = 560

/** The settings modal's width, which is where the password pages are drawn. */
const PAGE_WIDTH = 480

interface Unlock {
  password: string
  wrongTries: number
  error: boolean
  busy: boolean
}

const ignore = () => undefined

/**
 * The unlock screen in each state it reaches: asking, refused, offering Clear Device after the
 * third refusal, and opening the database.
 */
export const APP_PASSWORD_SCENARIOS: readonly AnyStory[] = [
  defineStory<Unlock>({
    component: 'unlock',
    story: 'states',
    width: SCREEN_WIDTH,
    sensitive: { rtl: true },
    variants: {
      asking: { password: '', wrongTries: 0, error: false, busy: false },
      refused: { password: 'hunter2', wrongTries: 1, error: true, busy: false },
      offeringClear: { password: 'hunter2', wrongTries: 3, error: true, busy: false },
      opening: { password: 'hunter22', wrongTries: 0, error: false, busy: true },
    },
    render: ({ error, ...unlock }) => (
      <YStack height={SCREEN_HEIGHT}>
        <UnlockView
          {...unlock}
          error={error ? tr('passwordIncorrect') : null}
          onPasswordChange={ignore}
          onSubmit={ignore}
          onClear={ignore}
          autoFocus={false}
        />
      </YStack>
    ),
  }),
  defineStory<{ action: 'set' | 'change' | 'remove' }>({
    component: 'passwordPage',
    story: 'actions',
    width: PAGE_WIDTH,
    sensitive: { rtl: true },
    variants: {
      set: { action: 'set' },
      change: { action: 'change' },
      remove: { action: 'remove' },
    },
    render: ({ action }) => <PasswordPage action={action} onDone={ignore} autoFocus={false} />,
  }),
]
