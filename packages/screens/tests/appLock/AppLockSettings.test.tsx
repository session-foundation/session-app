import { memoryPorts, resetPorts, setPorts } from '@session/app'
import { friends } from '@session/client/fake'
import { PENDING_COPY, tr } from '@session/localization'
import { createSessionStore } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { ModalStackRoot } from '@session/ui'
import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { PrivacyPage } from '#src/appPassword/PrivacyPage'

import { renderScreen } from '../support/render'
import { fakeAppLock } from './fakeAppLock'

const ID = ELEMENT.appLock

async function draw(available: boolean, unlockNames: 'apple' | 'android' = 'apple') {
  const lock = fakeAppLock({ available, unlockNames })
  setPorts(memoryPorts({ appLock: lock.port }))
  const { clients } = friends(['Alice', 'Bob'])
  const client = clients['Alice']
  if (!client) throw new Error('fixture did not produce a client')
  const store = createSessionStore(client)
  await store.actions.hydrate()
  renderScreen(
    <ModalStackRoot closeLabel={tr('close')} backLabel={tr('back')}>
      <PrivacyPage />
    </ModalStackRoot>,
    { store },
  )
  return { store, lock }
}

afterEach(() => {
  resetPorts()
})

describe('Screen Security', () => {
  it('turns the lock on without locking, and offers Lock After once it is on', async () => {
    const { store } = await draw(true)
    expect(screen.queryByTestId(ID.timeout)).toBeNull()
    await userEvent.click(screen.getByRole('switch', { name: tr('lockApp') }))
    await expect.poll(() => store.getState().appLock.enabled).toBe(true)
    expect(store.getState().appLocked).toBe(false)
    expect((await screen.findByTestId(ID.timeout)).textContent).toContain(
      PENDING_COPY.appLockTimeoutChoice(0),
    )
  })

  it('leaves it off, and says so, on a device with no passcode', async () => {
    const { store } = await draw(false)
    await userEvent.click(screen.getByRole('switch', { name: tr('lockApp') }))
    expect((await screen.findByTestId(ID.noPasscode)).textContent).toContain(
      tr('lockAppEnablePasscode'),
    )
    expect(store.getState().appLock.enabled).toBe(false)
  })

  it('greys the toggle on an Android device with no screen lock', async () => {
    const { store } = await draw(false, 'android')
    const toggle = screen.getByRole('switch', { name: tr('lockApp') })
    await expect.poll(() => (toggle as HTMLInputElement).disabled).toBe(true)
    await userEvent.click(toggle)
    expect(screen.queryByTestId(ID.noPasscode)).toBeNull()
    expect(store.getState().appLock.enabled).toBe(false)
  })

  it('asks for the device owner before turning the lock off, and stays on after a cancel', async () => {
    const { store, lock } = await draw(true)
    const toggle = screen.getByRole('switch', { name: tr('lockApp') })
    await userEvent.click(toggle)
    await expect.poll(() => store.getState().appLock.enabled).toBe(true)

    await userEvent.click(toggle)
    await expect.poll(() => lock.prompts).toEqual([PENDING_COPY.authenticateToTurnOffAppLock])
    expect(store.getState().appLock.enabled).toBe(true)

    lock.queue({ outcome: 'unlocked' })
    await userEvent.click(toggle)
    await expect.poll(() => store.getState().appLock.enabled).toBe(false)
    expect(lock.prompts).toHaveLength(2)
  })
})
