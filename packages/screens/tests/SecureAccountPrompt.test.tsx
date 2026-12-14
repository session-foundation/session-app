import { memoryPorts, resetPorts, setPorts } from '@session/app'
import { friends } from '@session/client/fake'
import { tr } from '@session/localization'
import { createSessionStore, type SessionStore } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { ModalStackRoot } from '@session/ui'
import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { SecureAccountPrompt } from '#src/SecureAccountPrompt'

import { renderScreen } from './support/render'

const ID = ELEMENT.secureAccount

async function alice(): Promise<{ store: SessionStore; bob: string }> {
  const { world, clients } = friends(['Alice', 'Bob'])
  const client = clients['Alice']
  if (!client) throw new Error('fixture did not produce a client')
  const store = createSessionStore(client)
  await store.actions.hydrate()
  return { store, bob: world.account('Bob').sessionId }
}

function draw(store: SessionStore): void {
  renderScreen(
    <ModalStackRoot closeLabel={tr('close')} backLabel={tr('back')}>
      <SecureAccountPrompt />
    </ModalStackRoot>,
    { store },
  )
}

beforeEach(() => {
  setPorts(memoryPorts())
})

afterEach(() => {
  resetPorts()
})

describe('SecureAccountPrompt', () => {
  it('waits for the 5th message sent, then asks for the recovery password alone', async () => {
    const { store, bob } = await alice()
    draw(store)
    for (let i = 1; i <= 4; i++) await store.actions.send(bob, { body: `Message ${String(i)}` })
    expect(screen.queryByTestId(ID.banner)).toBeNull()

    await store.actions.send(bob, { body: 'Message 5' })
    await screen.findByTestId(ID.banner)
    expect(screen.getByTestId(ID.step('recovery-password'))).toBeTruthy()
    // With no app password to offer there is one step: nothing to page to and nothing to close.
    for (const control of [ID.next, ID.previous, ID.close, ID.step('app-password')])
      expect(screen.queryByTestId(control)).toBeNull()
  })

  it('goes once the recovery password has been opened from it', async () => {
    const { store, bob } = await alice()
    for (let i = 1; i <= 5; i++) await store.actions.send(bob, { body: `Message ${String(i)}` })
    draw(store)
    await userEvent.click(await screen.findByTestId(ID.viewRecoveryPassword))
    await screen.findByTestId(ELEMENT.recoveryPassword.words)
    expect(store.getState().secureAccount.recoveryPasswordViewed).toBe(true)
    expect(screen.queryByTestId(ID.banner)).toBeNull()
  })

  it('never shows once the recovery password is hidden', async () => {
    const { store, bob } = await alice()
    await store.actions.hideRecoveryPassword()
    for (let i = 1; i <= 5; i++) await store.actions.send(bob, { body: `Message ${String(i)}` })
    draw(store)
    await expect.poll(() => store.getState().secureAccount.sentFiveMessages).toBe(true)
    expect(screen.queryByTestId(ID.banner)).toBeNull()
  })
})
