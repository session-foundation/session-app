import type { SessionClient } from '@session/client'

export interface NotificationYouDeps {
  client: Pick<SessionClient, 'setNotificationYou'>
  /** The person's word for themselves in the language now in use. */
  word: () => string
  /** Calls back on every change of language. */
  onLocaleChange: (listener: () => void) => void
  log: (message: string) => void
}

/**
 * Keeps the bridge's word for a mention of the person in their language, for the notifications it
 * decides while the app runs: saved now and on every change of language.
 *
 * A refusal is logged rather than left unhandled. It leaves mentions in the word saved before, and
 * a bridge that has no notifications to decide refuses every time.
 */
export function followNotificationYou(deps: NotificationYouDeps): void {
  const save = () => {
    deps.client.setNotificationYou(deps.word()).catch((error: unknown) => {
      deps.log(
        `could not save the word for a mention: ${error instanceof Error ? error.message : String(error)}`,
      )
    })
  }
  save()
  deps.onLocaleChange(save)
}
