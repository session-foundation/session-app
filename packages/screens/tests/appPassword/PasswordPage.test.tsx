import { memoryPorts, resetPorts, setPorts } from '@session/app'
import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'
import { ModalStackRoot } from '@session/ui'
import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PasswordPage, type PasswordAction } from '#src/appPassword/PasswordPage'

import { renderScreen } from '../support/render'
import { fakeAppPassword } from './fakeAppPassword'

const ID = ELEMENT.appPassword

function draw(action: PasswordAction, password: string | null) {
  const port = fakeAppPassword(password)
  setPorts(memoryPorts({ appPassword: port }))
  const onDone = vi.fn()
  renderScreen(
    <ModalStackRoot closeLabel={tr('close')} backLabel={tr('back')}>
      <PasswordPage action={action} onDone={onDone} />
    </ModalStackRoot>,
  )
  return { port, onDone }
}

async function fill(...values: string[]): Promise<void> {
  for (const [index, value] of values.entries()) {
    const field = screen.getByTestId(ID.field(index))
    await userEvent.clear(field)
    await userEvent.type(field, value)
  }
  await userEvent.click(screen.getByTestId(ID.submit))
}

afterEach(() => {
  resetPorts()
})

describe('PasswordPage', () => {
  it('refuses a short password and a confirmation that differs, before asking main', async () => {
    const { port, onDone } = draw('set', null)
    expect(screen.getByTestId(ID.forgetWarning).textContent).toBe(tr('passwordForgetWarning'))
    await fill('short', 'short')
    expect((await screen.findByTestId(ID.error(0))).textContent).toBe(
      tr('passwordErrorLength', { min: '6', max: '256' }),
    )
    await fill('long enough', 'long enougj')
    expect((await screen.findByTestId(ID.error(1))).textContent).toBe(tr('passwordErrorMatch'))
    expect(port.calls).toEqual([])

    await fill('long enough', 'long enough')
    await expect.poll(() => onDone.mock.calls.length).toBe(1)
    expect(port.password()).toBe('long enough')
  })

  it('says the current password is wrong, and changes nothing', async () => {
    const { port, onDone } = draw('change', 'hunter22')
    expect(screen.queryByTestId(ID.forgetWarning)).toBeNull()
    await fill('hunter23', 'new password', 'new password')
    expect((await screen.findByTestId(ID.error(0))).textContent).toBe(
      tr('passwordCurrentIncorrect'),
    )
    expect(onDone).not.toHaveBeenCalled()
    expect(port.password()).toBe('hunter22')

    await fill('hunter22', 'new password', 'new password')
    await expect.poll(() => port.password()).toBe('new password')
  })

  it('removes the password with the current one', async () => {
    const { port, onDone } = draw('remove', 'hunter22')
    await fill('hunter22')
    await expect.poll(() => onDone.mock.calls.length).toBe(1)
    expect(port.password()).toBeNull()
  })
})
