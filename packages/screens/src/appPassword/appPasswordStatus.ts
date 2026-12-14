import { requirePorts } from '@session/app'
import type { AppPasswordStatus } from '@session/basic-types'
import { useEffect, useSyncExternalStore } from 'react'

/**
 * The app password's status, as main last reported it: whether one is set, and how the key is kept
 * without one. Null until it has been asked, and always null where there is no app password.
 *
 * Not in the session store: it is main's to know, not libsession's, and it has to outlive the
 * store's reset on a clear -- which removes the password with the database, and is followed by a
 * read here.
 */
let current: AppPasswordStatus | null = null
const listeners = new Set<() => void>()

function publish(status: AppPasswordStatus | null): void {
  current = status
  for (const listener of listeners) listener()
}

/** Asks main again: on first use, and after anything that changes the answer. */
export async function refreshAppPasswordStatus(): Promise<void> {
  const port = requirePorts().appPassword
  publish(port === null ? null : await port.status())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const snapshot = () => current

/** The status, read on first use; null until then and where the platform has no app password. */
export function useAppPasswordStatus(): AppPasswordStatus | null {
  const status = useSyncExternalStore(subscribe, snapshot, snapshot)
  useEffect(() => {
    if (current === null) void refreshAppPasswordStatus().catch(() => undefined)
  }, [])
  return status
}

/**
 * The longest and shortest password allowed, and the characters: the desktop client's rules, so a
 * password set on one can be typed into the other.
 */
export const PASSWORD_LENGTH = { min: 6, max: 256 } as const
const PASSWORD_CHARACTERS = /^[a-zA-Z0-9-!?/\\()._`~@#$%^&*+=[\]{}|<>,;: ]+$/

export type PasswordProblem = 'length' | 'characters'

/** What is wrong with `password` as a new one, or null. */
export function passwordProblem(password: string): PasswordProblem | null {
  if (password.length < PASSWORD_LENGTH.min || password.length > PASSWORD_LENGTH.max)
    return 'length'
  return PASSWORD_CHARACTERS.test(password) ? null : 'characters'
}
