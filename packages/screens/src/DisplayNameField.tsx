import { tr } from '@session/localization'
import { Button, Icon, InputField, type InputFieldHandle, Text, XStack } from '@session/ui'
import type { Ref } from 'react'

import { displayNameAsStored, displayNameProblem, displayNameRemaining } from './displayName'

/** How close to the limit before the count is worth showing. */
const COUNTER_THRESHOLD = 10

/** Room reserved inside the field for the count, so the text never runs under it. */
const COUNTER_WIDTH_PX = 44

/** Room for the clear control: an `xs` circular button. */
const CLEAR_WIDTH_PX = 36

interface DisplayNameFieldTestIDs {
  input: string
  error: string
  counter: string
  /** Only where the field draws a clear control. */
  clear?: string | undefined
}

interface DisplayNameFieldProps {
  ref?: Ref<InputFieldHandle> | undefined
  value: string
  onChangeText: (value: string) => void
  /** The name as it is to be stored, edges taken off; only once it passes the rules. */
  onSubmit: (stored: string) => void
  /**
   * Say "enter a name" as soon as the field is empty, as well as on submit.
   *
   * On for an editor that opens holding a name, where emptying it is something done on purpose
   * and the message explains why Save has gone. Off for a field that starts empty, which is not
   * yet wrong while it is being filled in.
   */
  emptyIsLive?: boolean | undefined
  /** A refusal from somewhere the rules cannot see, such as the bridge. */
  error?: string | null | undefined
  /** Draws a control that empties the field, as the desktop client's profile editor does. */
  clearable?: boolean | undefined
  disabled?: boolean | undefined
  autoFocus?: boolean | undefined
  testIDs: DisplayNameFieldTestIDs
}

/**
 * A display name being typed: the field, its live checks and the count near the limit.
 *
 * **Too long is checked as it is typed, not on submit.** The legacy client validates live, and the
 * counter is why it is worth keeping -- it goes negative past the limit, which says how far over
 * but not what being over costs. The message is what gives the number meaning, so the two arrive
 * and leave together.
 */
export function DisplayNameField({
  ref,
  value,
  onChangeText,
  onSubmit,
  emptyIsLive = false,
  error = null,
  clearable = false,
  disabled = false,
  autoFocus = false,
  testIDs,
}: DisplayNameFieldProps) {
  const remaining = displayNameRemaining(value)
  const tooLong = remaining < 0
  const counting = remaining <= COUNTER_THRESHOLD
  const clearing = clearable && value !== ''
  const endWidth = (counting ? COUNTER_WIDTH_PX : 0) + (clearing ? CLEAR_WIDTH_PX : 0)

  return (
    <InputField
      ref={ref}
      value={value}
      onChangeText={onChangeText}
      validate={(next) => {
        const problem = displayNameProblem(next)
        if (problem === 'tooLong') return tr('displayNameErrorDescriptionShorter')
        if (problem === 'empty' && emptyIsLive) return tr('displayNameErrorDescription')
        return null
      }}
      validateOn="change"
      error={error}
      reserveErrorSpace
      errorTestID={testIDs.error}
      placeholder={tr('displayNameEnter')}
      autoCapitalize="words"
      autoFocus={autoFocus}
      disabled={disabled}
      onSubmit={(typed) => {
        // An empty field has nothing to say while it is being filled in, so the live check above
        // leaves it alone; the return key still refuses it.
        if (displayNameProblem(typed) === 'empty') return
        // Edges taken off and nothing else: see `displayName.ts` for why the characters between
        // them are left exactly as typed.
        onSubmit(displayNameAsStored(typed))
      }}
      testID={testIDs.input}
      endWidth={endWidth}
      /* A bare number: a count rather than copy, so it needs no string in the catalogue and reads
         the same in every language. It shows only near the limit and goes negative to say how far
         over. */
      end={
        endWidth === 0 ? undefined : (
          <XStack alignItems="center" gap="$2xs">
            {counting ? (
              <Text
                tone={tooLong ? 'danger' : 'secondary'}
                size="$label"
                fontVariant={['tabular-nums']}
                userSelect="none"
                testID={testIDs.counter}
              >
                {remaining}
              </Text>
            ) : null}
            {clearing ? (
              <Button
                variant="ghost"
                size="xs"
                circular
                accessibilityLabel={tr('clear')}
                disabled={disabled}
                {...(testIDs.clear === undefined ? {} : { testID: testIDs.clear })}
                onPress={() => {
                  onChangeText('')
                }}
                icon={<Icon name="x" size="sm" color="$textSecondary" />}
              />
            ) : null}
          </XStack>
        )
      }
    />
  )
}
