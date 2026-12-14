import type { AppPasswordPort } from '@session/app'
import type { DatabaseKeyStorage } from '@session/basic-types'

/** An app password held in memory, recording what it was asked. */
export function fakeAppPassword(
  initial: string | null,
  keyStorage: DatabaseKeyStorage = 'keychain',
): AppPasswordPort & { password: () => string | null; calls: string[] } {
  let password = initial
  const calls: string[] = []
  return {
    password: () => password,
    calls,
    status: () => Promise.resolve({ set: password !== null, keyStorage }),
    unlock: (typed) => {
      calls.push('unlock')
      return Promise.resolve(typed === password)
    },
    set: (next) => {
      calls.push('set')
      password = next
      return Promise.resolve()
    },
    change: (current, next) => {
      calls.push('change')
      if (current !== password) return Promise.resolve(false)
      password = next
      return Promise.resolve(true)
    },
    check: (typed) => {
      calls.push('check')
      return Promise.resolve(typed === password)
    },
    remove: (current) => {
      calls.push('remove')
      if (current !== password) return Promise.resolve(false)
      password = null
      return Promise.resolve(true)
    },
  }
}
