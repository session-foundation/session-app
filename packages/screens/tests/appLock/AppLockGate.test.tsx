import { memoryPorts, resetPorts, setPorts, type AppLockOutcome } from '@session/app'
import { friends } from '@session/client/fake'
import { tr } from '@session/localization'
import { createSessionStore, type SessionStore } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { ModalStackRoot } from '@session/ui'
import { act, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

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

  it('offers Tap to Unlock only once the prompt has been cancelled', async () => {
    const { lock, store } = await lockedStart()
    let cancel: (outcome: AppLockOutcome) => void = () => undefined
    lock.queue(
      new Promise<AppLockOutcome>((resolve) => {
        cancel = resolve
      }),
    )
    drawGate(store)
    await expect.poll(() => lock.prompts.length).toBe(1)
    expect(screen.getByTestId(ID.screen)).toBeTruthy()
    expect(screen.queryByTestId(ID.unlock)).toBeNull()

    act(() => {
      cancel({ outcome: 'cancelled' })
    })
    expect(await screen.findByTestId(ID.unlock)).toBeTruthy()
  })

  it('says why a prompt failed', async () => {
    const { lock, store } = await lockedStart()
    lock.queue({ outcome: 'failed', failure: 'lockout' })
    drawGate(store)
    expect((await screen.findByTestId(ID.failure)).textContent).toBe(
      tr('authenticateFailedTooManyAttempts'),
    )
  })

  it('stays locked and says why when the passcode has gone, and asks again on coming back', async () => {
    const { lock, store } = await lockedStart()
    lock.queue({ outcome: 'failed', failure: 'notAvailable' })
    drawGate(store)
    expect((await screen.findByTestId(ID.failure)).textContent).toBe(tr('lockAppEnablePasscode'))
    expect(store.getState().appLock.enabled).toBe(true)
    expect(store.getState().appLocked).toBe(true)

    // Away to set a passcode, and back.
    act(() => {
      lock.background(true)
    })
    lock.queue({ outcome: 'unlocked' })
    act(() => {
      lock.background(false)
    })
    await expect.poll(() => store.getState().appLocked).toBe(false)
    expect(lock.prompts).toHaveLength(2)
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

  it("times an absence by the port's clock, which setting the device's clock does not move", async () => {
    const { lock, store } = await lockedStart(60)
    lock.queue({ outcome: 'unlocked' })
    drawGate(store)
    await expect.poll(() => store.getState().appLocked).toBe(false)
    const deviceClock = vi.spyOn(Date, 'now')

    act(() => {
      lock.background(true)
    })
    expect(screen.queryByTestId(ID.unlock)).toBeNull()
    // Set back an hour while away: the absence is still the half minute the port's clock says.
    deviceClock.mockReturnValue(Date.now() - 3_600_000)
    lock.wait(30_000)
    act(() => {
      lock.background(false)
    })
    expect(store.getState().appLocked).toBe(false)
    expect(lock.prompts).toHaveLength(1)

    act(() => {
      lock.background(true)
    })
    lock.wait(61_000)
    lock.queue({ outcome: 'unlocked' })
    act(() => {
      lock.background(false)
    })
    await expect.poll(() => lock.prompts.length).toBe(2)
    deviceClock.mockRestore()
  })
})
