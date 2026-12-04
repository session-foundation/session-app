import { memoryPorts, resetPorts, setPorts } from '@session/app'
import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'
import { Button, ModalStackRoot, useModals } from '@session/ui'
import { byId, nodeOf } from '@session/render-tier'
import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { editDisplayName } from '#src/settings/editDisplayName'

import { renderScreen } from '../support/render'

const SESSION_ID = '05b2c7e1d4a8f3906e5c1b7d2a4f8e3c9b6d1a5e7f2c4b8d3a9e6f1c5b7d2a4e8f'
const OPEN = 'open-editor'

/** Stands in for the name in Settings: a press that opens the editor on `name`. */
function Opener({ name, rename }: { name: string; rename: (name: string) => Promise<void> }) {
  const modals = useModals()
  return (
    <Button
      testID={OPEN}
      onPress={() => {
        editDisplayName(modals, { sessionId: SESSION_ID, name, rename })
      }}
    >
      open
    </Button>
  )
}

async function open(
  rename: Mock<(name: string) => Promise<void>>,
  name = 'Alice',
): Promise<HTMLInputElement> {
  renderScreen(
    <ModalStackRoot closeLabel={tr('close')} backLabel={tr('back')}>
      <Opener name={name} rename={rename} />
    </ModalStackRoot>,
  )
  await userEvent.click(screen.getByTestId(OPEN))
  return byId(ELEMENT.settings.displayNameEditorInput) as HTMLInputElement
}

function saveDisabled(): boolean | undefined {
  return nodeOf(ELEMENT.settings.displayNameEditorSave)?.disabled
}

/** What the field says, or '' when it says nothing (the message is not drawn then). */
function errorText(): string {
  return screen.queryByTestId(ELEMENT.settings.displayNameEditorError)?.textContent ?? ''
}

beforeEach(() => {
  setPorts(memoryPorts())
})

afterEach(() => {
  resetPorts()
})

describe('the display name editor', () => {
  it('opens on the saved name, with Save disabled until it changes', async () => {
    const input = await open(vi.fn(() => Promise.resolve()))
    expect(nodeOf(ELEMENT.settings.displayNameEditor)).not.toBeNull()
    expect(input.value).toBe('Alice')
    expect(saveDisabled()).toBe(true)

    await userEvent.type(input, ' ')
    // Only the edges changed, which is not a change once they come off.
    expect(saveDisabled()).toBe(true)

    await userEvent.type(input, 'B')
    expect(saveDisabled()).toBe(false)
  })

  it('saves the name with its edges off and closes', async () => {
    const rename = vi.fn(() => Promise.resolve())
    const input = await open(rename)
    await userEvent.clear(input)
    await userEvent.type(input, '  Alicia ')
    await userEvent.click(byId(ELEMENT.settings.displayNameEditorSave))
    expect(rename).toHaveBeenCalledWith('Alicia')
    await vi.waitFor(() => expect(nodeOf(ELEMENT.settings.displayNameEditor)).toBeNull())
  })

  it('saves from the return key, as Save would', async () => {
    const rename = vi.fn(() => Promise.resolve())
    const input = await open(rename)
    await userEvent.type(input, 'a{Enter}')
    expect(rename).toHaveBeenCalledWith('Alicea')
  })

  it('does nothing on return while the name is unchanged', async () => {
    const rename = vi.fn(() => Promise.resolve())
    const input = await open(rename)
    await userEvent.type(input, '{Enter}')
    expect(rename).not.toHaveBeenCalled()
    expect(nodeOf(ELEMENT.settings.displayNameEditor)).not.toBeNull()
  })

  it('asks for a name when emptied, and for a shorter one past the limit', async () => {
    const input = await open(vi.fn(() => Promise.resolve()))
    await userEvent.click(byId(ELEMENT.settings.displayNameEditorClear))
    expect(input.value).toBe('')
    expect(errorText()).toBe(tr('displayNameErrorDescription'))
    expect(saveDisabled()).toBe(true)

    await userEvent.type(input, 'x'.repeat(36))
    expect(errorText()).toBe(tr('displayNameErrorDescriptionShorter'))
    expect(byId(ELEMENT.settings.displayNameEditorCounter).textContent).toBe('-1')
    expect(saveDisabled()).toBe(true)
  })

  it('says so when the save is refused, keeping the typed name, and again on a retry', async () => {
    const rename = vi.fn(() => Promise.reject(new Error('refused')))
    const input = await open(rename)
    await userEvent.type(input, 'B')
    await userEvent.click(byId(ELEMENT.settings.displayNameEditorSave))
    await vi.waitFor(() => expect(errorText()).toBe(tr('errorGeneric')))
    expect(nodeOf(ELEMENT.settings.displayNameEditor)).not.toBeNull()
    expect(input.value).toBe('AliceB')

    await userEvent.type(input, 'C')
    expect(errorText()).toBe('')
    await userEvent.click(byId(ELEMENT.settings.displayNameEditorSave))
    await vi.waitFor(() => expect(errorText()).toBe(tr('errorGeneric')))
    expect(rename).toHaveBeenCalledTimes(2)
  })

  it('leaves on Cancel without saving', async () => {
    const rename = vi.fn(() => Promise.resolve())
    const input = await open(rename)
    await userEvent.type(input, 'B')
    await userEvent.click(byId(ELEMENT.settings.displayNameEditorCancel))
    expect(rename).not.toHaveBeenCalled()
    expect(nodeOf(ELEMENT.settings.displayNameEditor)).toBeNull()
  })
})
