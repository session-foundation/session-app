import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'
import { AlertBox, Avatar, Button, type Modals, YStack } from '@session/ui'
import { useState, useSyncExternalStore } from 'react'

import { displayNameAsStored, displayNameProblem } from '../displayName'
import { DisplayNameField } from '../DisplayNameField'

/** For the preview's presses, which go nowhere. */
const noop = (): void => undefined

/** The desktop client's extra-large avatar, which its profile editor draws above the name. */
const EDITOR_AVATAR_PX = 80

interface DraftState {
  name: string
  saving: boolean
  /** The last save was refused and nothing has been typed since. */
  refused: boolean
}

/**
 * What the editor's body and its actions both read.
 *
 * The modal stack draws an alert's body and its footer as two separate trees, and the Save in one
 * has to know what is typed in the other. One small store per open editor, rather than the
 * session store, because a half-typed name belongs to the dialog and goes with it.
 */
interface Draft {
  get: () => DraftState
  set: (change: Partial<DraftState>) => void
  subscribe: (listener: () => void) => () => void
}

function createDraft(initial: Pick<DraftState, 'name'> & Partial<DraftState>): Draft {
  let state: DraftState = { saving: false, refused: false, ...initial }
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set: (change) => {
      state = { ...state, ...change }
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function useDraft(draft: Draft): DraftState {
  return useSyncExternalStore(draft.subscribe, draft.get)
}

/** Whether Save has anything to do: a name that passes the rules and differs from the saved one. */
function canSave(state: DraftState, savedName: string): boolean {
  return (
    !state.saving &&
    displayNameProblem(state.name) === null &&
    displayNameAsStored(state.name) !== savedName
  )
}

interface EditorProps {
  draft: Draft
  savedName: string
  /** Saves what is typed, when `canSave` allows it. */
  onSave: () => void
  onCancel: () => void
}

function EditorBody({
  draft,
  savedName,
  onSave,
  sessionId,
  autoFocus,
}: EditorProps & { sessionId: string; autoFocus: boolean }) {
  const state = useDraft(draft)
  return (
    <YStack alignItems="center" gap="$md" paddingTop="$sm">
      {/* TODO: pressing the picture should open the picture editor, as on desktop. Changing
          the display picture waits on libsession uploading our own. */}
      <Avatar id={sessionId} name={savedName} size={EDITOR_AVATAR_PX} />
      <YStack alignSelf="stretch">
        <DisplayNameField
          value={state.name}
          onChangeText={(name) => {
            // A refusal describes the attempt before this keystroke; dropping it here is also what
            // lets the field latch the next one, which it does only when `error` changes.
            draft.set({ name, refused: false })
          }}
          onSubmit={onSave}
          emptyIsLive
          error={state.refused ? tr('errorGeneric') : null}
          clearable
          disabled={state.saving}
          autoFocus={autoFocus}
          testIDs={{
            input: ELEMENT.settings.displayNameEditorInput,
            error: ELEMENT.settings.displayNameEditorError,
            counter: ELEMENT.settings.displayNameEditorCounter,
            clear: ELEMENT.settings.displayNameEditorClear,
          }}
        />
      </YStack>
    </YStack>
  )
}

function EditorActions({ draft, savedName, onSave, onCancel }: EditorProps) {
  const state = useDraft(draft)
  return (
    <>
      <Button
        variant="ghost"
        fill
        borderRadius="$none"
        disabled={!canSave(state, savedName)}
        loading={state.saving}
        testID={ELEMENT.settings.displayNameEditorSave}
        onPress={onSave}
      >
        {tr('save')}
      </Button>
      <Button
        variant="ghost"
        fill
        borderRadius="$none"
        // In the danger colour, as the desktop client draws this editor's Cancel.
        destructive
        disabled={state.saving}
        testID={ELEMENT.settings.displayNameEditorCancel}
        onPress={onCancel}
      >
        {tr('cancel')}
      </Button>
    </>
  )
}

/**
 * Saves what is typed, then `done`. A refusal stays in the dialog with the typed name, so nothing
 * has to be typed again, and the name in Settings is left as it was.
 *
 * Not locked while it runs, unlike Clear All Data: a rename is one local write, and leaving
 * mid-save cancels nothing that would need saying.
 */
function save(
  draft: Draft,
  savedName: string,
  rename: (name: string) => Promise<void>,
  done: () => void,
): void {
  const state = draft.get()
  if (!canSave(state, savedName)) return
  draft.set({ saving: true, refused: false })
  rename(displayNameAsStored(state.name)).then(done, () => {
    draft.set({ saving: false, refused: true })
  })
}

/**
 * Opens the editor for the account's display name: the desktop client's Update Profile
 * Information dialog, on every platform.
 *
 * Save stays disabled until the name differs from the saved one and passes the onboarding rules,
 * which are shown live: an emptied field asks for a name, an overlong one for a shorter name.
 */
export function editDisplayName(
  modals: Modals,
  {
    sessionId,
    name,
    rename,
  }: { sessionId: string; name: string; rename: (name: string) => Promise<void> },
): void {
  const draft = createDraft({ name })
  const close = (): void => {
    modals.dismiss(id)
  }
  const editor: EditorProps = {
    draft,
    savedName: name,
    onSave: () => {
      save(draft, name, rename, close)
    },
    onCancel: close,
  }
  const id = modals.present({
    kind: 'alert',
    testID: ELEMENT.settings.displayNameEditor,
    // Cancel is one of the actions; the scrim and Escape still leave.
    showClose: false,
    initial: {
      title: tr('updateProfileInformation'),
      render: () => <EditorBody {...editor} sessionId={sessionId} autoFocus />,
      footer: () => <EditorActions {...editor} />,
    },
  })
}

/**
 * The editor in a given state, drawn in the alert box the modal stack draws it in. For the
 * catalog, which has no presses to reach the states with and no modal stack to open it in.
 */
export function DisplayNameEditorPreview({
  sessionId,
  savedName,
  typed = savedName,
  refused = false,
  saving = false,
}: {
  sessionId: string
  savedName: string
  typed?: string | undefined
  refused?: boolean | undefined
  saving?: boolean | undefined
}) {
  const [draft] = useState(() => createDraft({ name: typed, refused, saving }))
  const editor: EditorProps = { draft, savedName, onSave: noop, onCancel: noop }
  return (
    <AlertBox
      title={tr('updateProfileInformation')}
      closeLabel={tr('close')}
      showClose={false}
      onClose={noop}
      testID={ELEMENT.settings.displayNameEditor}
      // There is no cross to address; the stack passes '' for the same reason.
      closeTestID=""
      actions={<EditorActions {...editor} />}
    >
      {/* No focus: a page of these would ring whichever cell happened to take it last. */}
      <EditorBody {...editor} sessionId={sessionId} autoFocus={false} />
    </AlertBox>
  )
}
