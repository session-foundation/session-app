import { memoryPorts, resetPorts, setPorts } from '@session/app'
import { friends } from '@session/client/fake'
import { tr } from '@session/localization'
import { createSessionStore, type SessionStore } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { ModalStackRoot } from '@session/ui'
import { act, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { AppLockGate } from '#src/appLock/AppLockGate'

import { renderScreen } from '../support/render'
import { fakeAppLock } from './fakeAppLock'

const ID = ELEMENT.appLock

/** Alice with the lock on, started again as a cold start reads it, and the gate drawn. */
async function lockedStart(timeoutSec = 0) {
  const lock = fakeAppLock()
  setPorts(memoryPorts({ appLock: lock.port }))
  const { clients } = friends(['Alice', 'Bob'])
  const client = clients['Alice']
  if (!client) throw new Error('fixture did not produce a client')
  const first = createSessionStore(client)
  await first.actions.hydrate()
  await first.actions.setAppLockEnabled(true)
  await first.actions.setAppLockTimeout(timeoutSec)
  const store: SessionStore = createSessionStore(client)
  await store.actions.hydrate()
  return { lock, store }
}

function drawGate(store: SessionStore): void {
  renderScreen(
    <ModalStackRoot closeLabel={tr('close')} backLabel={tr('back')}>
      <AppLockGate />
    </ModalStackRoot>,
    { store },
  )
}

afterEach(() => {
  resetPorts()
})

describe('AppLockGate', () => {
  it('asks by itself on a locked start, and opens on success', async () => {
    const { lock, store } = await lockedStart()
    lock.queue({ outcome: 'unlocked' })
    drawGate(store)
    await expect.poll(() => store.getState().appLocked).toBe(false)
    expect(lock.prompts).toEqual([tr('authenticateToOpen')])
  })

  it('stays locked after a cancel without asking again, until Tap to Unlock', async () => {
    const { lock, store } = await lockedStart()
    drawGate(store)
    const unlock = await screen.findByTestId(ID.unlock)
    await expect.poll(() => lock.prompts.length).toBe(1)
    expect(store.getState().appLocked).toBe(true)
    expect(screen.queryByTestId(ID.failure)).toBeNull()

    lock.queue({ outcome: 'unlocked' })
    await userEvent.click(unlock)
    await expect.poll(() => store.getState().appLocked).toBe(false)
    expect(lock.prompts).toHaveLength(2)
  })

  it('says why a prompt failed', async () => {
    const { lock, store } = await lockedStart()
    lock.queue({ outcome: 'failed', failure: 'lockout' })
    drawGate(store)
    expect((await screen.findByTestId(ID.failure)).textContent).toBe(
      tr('authenticateFailedTooManyAttempts'),
    )
  })

  it('locks as the app goes to the background, and asks when it comes back', async () => {
    const { lock, store } = await lockedStart()
    lock.queue({ outcome: 'unlocked' })
    drawGate(store)
    await expect.poll(() => store.getState().appLocked).toBe(false)

    act(() => {
      lock.background(true)
    })
    expect(store.getState().appLocked).toBe(true)
    expect(lock.prompts).toHaveLength(1)
    lock.queue({ outcome: 'unlocked' })
    act(() => {
      lock.background(false)
    })
    await expect.poll(() => store.getState().appLocked).toBe(false)
    expect(lock.prompts).toHaveLength(2)
  })
})
