import { tr } from '@session/localization'
import { Button, Icon, InputField, type InputFieldHandle } from '@session/ui'
import { useState, type Ref } from 'react'

/** Room reserved inside the field for the reveal toggle, as on the recovery phrase field. */
const TOGGLE_WIDTH = 48

interface PasswordFieldProps {
  ref?: Ref<InputFieldHandle> | undefined
  value: string
  onChangeText: (value: string) => void
  onSubmit: () => void
  placeholder: string
  /** A refusal from the last attempt, latched by the field until the next keystroke. */
  error: string | null
  disabled: boolean
  autoFocus: boolean
  /** On where a button sits below that should not move when a message arrives; see `InputField`. */
  reserveErrorSpace: boolean
  testID: string
  revealTestID: string
  errorTestID: string
}

/**
 * A password, concealed until its toggle is pressed, and what was wrong with the last attempt.
 *
 * Private, so no keyboard learns it and no browser offers to save it: it is typed every time the
 * app starts, which is the point.
 */
export function PasswordField({
  ref,
  value,
  onChangeText,
  onSubmit,
  placeholder,
  error,
  disabled,
  autoFocus,
  reserveErrorSpace,
  testID,
  revealTestID,
  errorTestID,
}: PasswordFieldProps) {
  const [revealed, setRevealed] = useState(false)
  return (
    <InputField
      {...(ref === undefined ? {} : { ref })}
      value={value}
      onChangeText={onChangeText}
      onSubmit={onSubmit}
      error={error}
      disabled={disabled}
      autoFocus={autoFocus}
      placeholder={placeholder}
      autoCapitalize="none"
      private
      secureTextEntry={!revealed}
      reserveErrorSpace={reserveErrorSpace}
      testID={testID}
      errorTestID={errorTestID}
      endWidth={TOGGLE_WIDTH}
      end={(showing) => (
        <Button
          variant="ghost"
          size="xs"
          circular
          accessibilityLabel={revealed ? tr('hide') : tr('show')}
          testID={revealTestID}
          onPress={() => {
            setRevealed((was) => !was)
          }}
          icon={
            <Icon
              name={revealed ? 'eyeOff' : 'eye'}
              size="lg"
              color={showing ? '$dangerColor' : '$textSecondary'}
            />
          }
        />
      )}
    />
  )
}
