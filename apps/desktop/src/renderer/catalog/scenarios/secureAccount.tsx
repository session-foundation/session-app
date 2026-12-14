import { SecureAccountPrompt } from '@session/screens'
import { defineStory, type AnyStory } from '@session/ui/catalog'

/**
 * The banner over the conversation list as every platform draws it until there is an app
 * password: the recovery password step on its own, with no pager and no progress bar.
 */
export const SECURE_ACCOUNT_SCENARIOS: readonly AnyStory[] = [
  defineStory<Record<string, never>>({
    component: 'secureAccountPrompt',
    story: 'conversationList',
    width: 360,
    sensitive: { accent: true, rtl: true, responsive: true },
    variants: { recoveryPassword: {} },
    render: () => <SecureAccountPrompt />,
  }),
]
