import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'
import { Button, type InputFieldHandle } from '@session/ui'
import { useRef, useState } from 'react'

import { displayNameProblem } from '../displayName'
import { DisplayNameField } from '../DisplayNameField'
import { OnboardingStep } from './OnboardingStep'

interface PickDisplayNameScreenProps {
  /**
   * Whether a restore gave up on the way here, which changes what the screen says.
   *
   * Not cosmetic. In the ordinary case this is a question; after a failed restore it is an
   * explanation of why the account that was just restored has no name on it, and the person
   * did not ask to be here.
   */
  afterFailedRestore: boolean
  onBack: () => void
  onContinue: (name: string) => void
  /** What was typed last time, when this screen is being asked again. */
  initialName?: string
  /** The bridge refused to make or name the account. Nothing about the name itself is wrong. */
  rejected?: boolean
  busy?: boolean
}

/**
 * Naming the account.
 *
 * The field and its checks are `DisplayNameField`'s, shared with the editor in Settings.
 */
export function PickDisplayNameScreen({
  afterFailedRestore,
  onBack,
  onContinue,
  initialName = '',
  rejected: refused = false,
  busy = false,
}: PickDisplayNameScreenProps) {
  const [name, setName] = useState(initialName)
  const field = useRef<InputFieldHandle>(null)

  const tooLong = displayNameProblem(name) === 'tooLong'

  return (
    <OnboardingStep
      title={afterFailedRestore ? tr('displayNameNew') : tr('displayNamePick')}
      description={afterFailedRestore ? tr('displayNameErrorNew') : tr('displayNameDescription')}
      onBack={onBack}
      // A back press while the account is being made, or discarded, starts a second one.
      backDisabled={busy}
      testID={ELEMENT.onboarding.displayNameScreen}
      footer={
        <Button
          // Outlined in the accent, like the landing screen's second button: the legacy clients
          // draw every onboarding Continue that way, stroke and label in the primary colour.
          variant="outlineAccent"
          testID={ELEMENT.onboarding.continueButton}
          loading={busy}
          // Nothing to submit, too long to submit, or the name was refused and nothing has
          // changed since. A refusal from the bridge is the exception: the name may be fine and
          // the account simply could not be made, so pressing again is the right thing to be able
          // to do.
          disabled={name.trim().length === 0 || tooLong}
          // Through the field, so the button refuses what the keyboard would refuse.
          onPress={() => field.current?.submit()}
        >
          {tr('theContinue')}
        </Button>
      }
    >
      <DisplayNameField
        ref={field}
        value={name}
        onChangeText={setName}
        // The bridge declining is not a complaint about the name: it may be perfectly good and the
        // account simply could not be made.
        error={refused ? tr('errorGeneric') : null}
        autoFocus
        onSubmit={onContinue}
        testIDs={{
          input: ELEMENT.onboarding.displayNameInput,
          error: ELEMENT.onboarding.displayNameError,
          counter: ELEMENT.onboarding.displayNameCounter,
        }}
      />
    </OnboardingStep>
  )
}
