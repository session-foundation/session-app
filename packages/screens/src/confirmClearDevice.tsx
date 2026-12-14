import { tr } from '@session/localization'
import { Button, type Modals } from '@session/ui'
import { useState } from 'react'

import { LocalizedText } from './LocalizedText'

interface ClearDevice {
  ids: { dialog: string; confirm: string; cancel: string }
  /** Each press, by name: 'confirm clear' and 'cancel clear'. */
  log: (control: string) => void
  clear: () => Promise<void>
}

/**
 * Asks before clearing, as every other destructive confirmation does: Clear beside Cancel, under
 * what is about to be lost and the one thing that can bring the account back.
 */
export function confirmClearDevice(modals: Modals, clear: ClearDevice): void {
  const id = modals.present({
    kind: 'alert',
    testID: clear.ids.dialog,
    // No cross: somebody deciding whether to erase their account should read the word Cancel.
    showClose: false,
    initial: {
      title: tr('clearDevice'),
      render: () => (
        <LocalizedText
          text={tr('databaseErrorClearDeviceWarning')}
          size="$body"
          textAlign="center"
        />
      ),
      footer: () => <ClearActions modals={modals} id={id} {...clear} />,
    },
  })
}

/** Locked while the clear runs, so nothing can look like a cancel of what is already happening. */
function ClearActions({
  modals,
  id,
  ids,
  log,
  clear,
}: ClearDevice & { modals: Modals; id: string }) {
  const [running, setRunning] = useState(false)
  return (
    <>
      <Button
        variant="ghost"
        fill
        borderRadius="$none"
        destructive
        disabled={running}
        testID={ids.confirm}
        onPress={() => {
          log('confirm clear')
          setRunning(true)
          modals.lock(id)
          // A failure is shown by the screen behind: the store sets it as the start's reason.
          void clear()
            .catch(() => {})
            .finally(() => {
              modals.dismissAll()
            })
        }}
      >
        {tr('clear')}
      </Button>
      <Button
        variant="ghost"
        fill
        borderRadius="$none"
        disabled={running}
        testID={ids.cancel}
        onPress={() => {
          log('cancel clear')
          modals.dismiss(id)
        }}
      >
        {tr('cancel')}
      </Button>
    </>
  )
}
