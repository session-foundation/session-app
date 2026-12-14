import { memoryPorts, resetPorts, setPorts } from '@session/app'
import { friends } from '@session/client/fake'
import { tr } from '@session/localization'
import { createSessionStore, type SessionStore } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { ModalStackRoot } from '@session/ui'
import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { UnlockScreen } from '#src/appPassword/UnlockScreen'

import { renderScreen } from '../support/render'
import { fakeAppPassword } from './fakeAppPassword'

const ID = ELEMENT.unlock

function draw(password: string): { store: SessionStore; port: ReturnType<typeof fakeAppPassword> } {
  const port = fakeAppPassword(password)
  setPorts(memoryPorts({ appPassword: port }))
  const { clients } = friends(['Alice', 'Bob'])
  const client = clients['Alice']
  if (!client) throw new Error('fixture did not produce a client')
  const store = createSessionStore(client)
  renderScreen(
    <ModalStackRoot closeLabel={tr('close')} backLabel={tr('back')}>
      <UnlockScreen />
    </ModalStackRoot>,
    { store },
  )
  return { store, port }
}

async function attempt(password: string): Promise<void> {
  const field = screen.getByTestId(ID.input)
  await userEvent.clear(field)
  await userEvent.type(field, password)
  await userEvent.click(screen.getByTestId(ID.submit))
}

afterEach(() => {
  resetPorts()
})

describe('UnlockScreen', () => {
  it('refuses a wrong password, and offers Clear Device only after the third', async () => {
    draw('hunter22')
    await attempt('wrong one')
    expect((await screen.findByTestId(ID.error)).textContent).toBe(tr('passwordIncorrect'))
    await attempt('wrong two')
    expect(screen.queryByTestId(ID.clear)).toBeNull()
    expect(screen.getByTestId(ID.submit).textContent).toBe(tr('done'))

    await attempt('wrong three')
    await screen.findByTestId(ID.clear)
    expect(screen.getByTestId(ID.submit).textContent).toBe(tr('tryAgain'))
  })

  it('starts the app once the password has opened the database', async () => {
    const { store, port } = draw('hunter22')
    await attempt('hunter22')
    await expect.poll(() => store.getState().hydrated).toBe(true)
    expect(port.calls).toEqual(['unlock'])
  })

  it('clears the device only once Clear is confirmed', async () => {
    const { store } = draw('hunter22')
    for (const wrong of ['a1', 'b2', 'c3']) await attempt(wrong)
    await userEvent.click(await screen.findByTestId(ID.clear))
    await userEvent.click(await screen.findByTestId(ID.cancelClear))
    expect(store.getState().hydrated).toBe(false)

    await userEvent.click(screen.getByTestId(ID.clear))
    await userEvent.click(await screen.findByTestId(ID.confirmClearButton))
    // The store starts again on the new database, which has no account: onboarding.
    await expect.poll(() => store.getState().hydrated).toBe(true)
    expect(store.getState().account?.haveAccount).not.toBe(true)
  })
})
