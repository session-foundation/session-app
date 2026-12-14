import { memoryPorts, resetPorts, setPorts, type Ports } from '@session/app'
import { friends } from '@session/client/fake'
import { PENDING_COPY, tr } from '@session/localization'
import { createSessionStore } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { ModalStackRoot } from '@session/ui'
import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useEffect } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { useConfirmOwner, type ConfirmOwner } from '#src/confirmOwner'
import { ToastLayer } from '#src/ToastLayer'

import { fakeAppLock } from './appLock/fakeAppLock'
import { fakeAppPassword } from './appPassword/fakeAppPassword'
import { renderScreen } from './support/render'

const ID = ELEMENT.ownerCheck

function Probe({ onReady }: { onReady: (confirm: ConfirmOwner) => void }) {
  const confirm = useConfirmOwner()
  useEffect(() => {
    onReady(confirm)
  }, [confirm, onReady])
  return null
}

/** The check, drawn under a modal stack, with these ports and app lock on or off. */
async function draw(ports: Partial<Ports>, appLockOn = false): Promise<ConfirmOwner> {
  setPorts(memoryPorts(ports))
  const { clients } = friends(['Alice', 'Bob'])
  const client = clients['Alice']
  if (!client) throw new Error('fixture did not produce a client')
  const store = createSessionStore(client)
  await store.actions.hydrate()
  if (appLockOn) await store.actions.setAppLockEnabled(true)
  let confirm: ConfirmOwner | null = null
  renderScreen(
    <ModalStackRoot closeLabel={tr('close')} backLabel={tr('back')}>
      <Probe
        onReady={(ready) => {
          confirm = ready
        }}
      />
      <ToastLayer />
    </ModalStackRoot>,
    { store },
  )
  await expect.poll(() => confirm).not.toBeNull()
  return (reason) => {
    if (confirm === null) throw new Error('not drawn')
    return confirm(reason)
  }
}

afterEach(() => {
  resetPorts()
})

describe('confirmOwner on desktop', () => {
  it('asks for the app password until it is right, opening nothing', async () => {
    const password = fakeAppPassword('hunter22')
    const confirm = await draw({ appPassword: password })
    const answer = confirm('recoveryPassword')

    const field = await screen.findByTestId(ID.password)
    await userEvent.type(field, 'wrong{Enter}')
    expect((await screen.findByTestId(ID.error)).textContent).toBe(tr('passwordIncorrect'))

    await userEvent.clear(field)
    await userEvent.type(field, 'hunter22')
    await userEvent.click(screen.getByTestId(ID.done))
    expect(await answer).toBe(true)
    expect(password.calls).toEqual(['check', 'check'])
    await expect.poll(() => screen.queryByTestId(ID.prompt)).toBeNull()
  })

  it('answers no to a cancel', async () => {
    const confirm = await draw({ appPassword: fakeAppPassword('hunter22') })
    const answer = confirm('recoveryPassword')
    await userEvent.click(await screen.findByTestId(ID.cancel))
    expect(await answer).toBe(false)
  })

  it('goes ahead without asking where no password is set', async () => {
    const confirm = await draw({ appPassword: fakeAppPassword(null) })
    expect(await confirm('recoveryPassword')).toBe(true)
    expect(screen.queryByTestId(ID.prompt)).toBeNull()
  })
})

describe('confirmOwner on the phones', () => {
  it("asks for the device's authentication with app lock on, naming what it is for", async () => {
    const lock = fakeAppLock()
    const confirm = await draw({ appLock: lock.port }, true)
    lock.queue({ outcome: 'unlocked' })
    expect(await confirm('recoveryPassword')).toBe(true)
    lock.queue({ outcome: 'cancelled' })
    expect(await confirm('recoveryPassword')).toBe(false)
    expect(lock.prompts).toEqual([
      PENDING_COPY.authenticateToViewRecoveryPassword,
      PENDING_COPY.authenticateToViewRecoveryPassword,
    ])
  })

  it('says why a prompt failed, and answers no', async () => {
    const lock = fakeAppLock()
    const confirm = await draw({ appLock: lock.port }, true)
    lock.queue({ outcome: 'failed', failure: 'lockout' })
    expect(await confirm('recoveryPassword')).toBe(false)
    expect(await screen.findByText(tr('authenticateFailedTooManyAttempts'))).toBeTruthy()
  })

  it('goes ahead without asking with app lock off', async () => {
    const lock = fakeAppLock()
    const confirm = await draw({ appLock: lock.port })
    expect(await confirm('recoveryPassword')).toBe(true)
    expect(lock.prompts).toEqual([])
  })
})
