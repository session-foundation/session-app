import type { ElementId } from '@session/test-ids'
import { XStack, YStack } from 'tamagui'

import { Button } from './Button'
import { Icon } from './Icon'
import type { IconName } from './Icon.types'
import { isLayoutRtl } from './layoutDirection'
import { Progress } from './Progress'
import { SIZE_SCALE } from './scales'
import { Text } from './Text'
import type { WithTestID } from './with'

/** How a checklist row reads: done, the page showing, still to come, or skipped past unsafely. */
export type SecureAccountStepState = 'done' | 'current' | 'todo' | 'warning'

export interface SecureAccountStep {
  label: string
  state: SecureAccountStepState
  testID: ElementId
}

/** A labelled control the banner draws: the words come from the caller, which has the catalogue. */
export interface SecureAccountControl {
  label: string
  onPress: () => void
  testID: ElementId
}

type Shared = WithTestID & { title: string }

/** A page of the checklist: one step, with the button that does it. */
type StepsVariant = {
  confirm?: undefined
  /** The share of the steps done, 0 to 1; null where there is only one step to measure. */
  progress: number | null
  steps: SecureAccountStep[]
  /** One paragraph each. */
  descriptions: string[]
  action: SecureAccountControl
  /** The pager's controls, each drawn only where given. */
  next?: SecureAccountControl | undefined
  previous?: SecureAccountControl | undefined
  close?: SecureAccountControl | undefined
}

/** Asked in the banner itself, not a dialog, when the user closes a step that can be skipped. */
type ConfirmVariant = {
  confirm: {
    description: string
    accept: SecureAccountControl
    dismiss: SecureAccountControl
  }
}

export type SecureAccountBannerProps = Shared & (StepsVariant | ConfirmVariant)

/** Next points the way the page reads, so the chevrons swap in a mirrored layout. */
function pagerIcons(): { next: IconName; previous: IconName } {
  return isLayoutRtl()
    ? { next: 'chevronLeft', previous: 'chevronRight' }
    : { next: 'chevronRight', previous: 'chevronLeft' }
}

function PagerButton({ control, icon }: { control: SecureAccountControl; icon: IconName }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      circular
      icon={<Icon name={icon} size="sm" color="$textSecondary" />}
      accessibilityLabel={control.label}
      onPress={control.onPress}
      testID={control.testID}
    />
  )
}

/** The glyph's box, so an open circle takes the room the icons beside it take. */
const MARK_SIZE_PX = SIZE_SCALE.sm

function StepMark({ state }: { state: SecureAccountStepState }) {
  if (state === 'done') return <Icon name="circleCheck" size="sm" color="$primaryColor" />
  if (state === 'warning') return <Icon name="triangleAlert" size="sm" color="$warningColor" />
  return (
    <YStack
      width={MARK_SIZE_PX}
      height={MARK_SIZE_PX}
      flexShrink={0}
      borderRadius="$full"
      borderWidth={1.5}
      borderColor={state === 'todo' ? '$textSecondary' : '$textPrimary'}
    />
  )
}

/**
 * A row's words stay in a text colour in every state. Only the glyph is amber for a warning: the
 * warning colour is not held to text contrast on this surface in every theme, and the glyph needs
 * only 3:1.
 */
function StepRow({ step }: { step: SecureAccountStep }) {
  return (
    <XStack alignItems="center" gap="$sm" testID={step.testID}>
      <StepMark state={step.state} />
      <Text
        size="$label"
        flex={1}
        minWidth={0}
        tone={step.state === 'todo' ? 'secondary' : 'primary'}
        weight={step.state === 'current' ? 'semibold' : 'regular'}
      >
        {step.label}
      </Text>
    </XStack>
  )
}

function Title({ title }: { title: string }) {
  return (
    <XStack flex={1} minWidth={0} alignItems="center" gap="$xs">
      <Icon name="triangleAlert" size="sm" color="$warningColor" />
      <Text size="$body" weight="semibold" flex={1} minWidth={0}>
        {title}
      </Text>
    </XStack>
  )
}

/**
 * The "Secure your account" banner at the top of the conversation list: a checklist of the steps
 * that keep an account from being lost, one step to a page, or the question asked when a step is
 * skipped. Which page, which steps and which words are the caller's.
 */
export function SecureAccountBanner(props: SecureAccountBannerProps) {
  const { title, testID } = props

  if (props.confirm !== undefined) {
    const { description, accept, dismiss } = props.confirm
    return (
      <YStack
        backgroundColor="$backgroundSecondary"
        borderBottomWidth={1}
        borderColor="$bordersColor"
        padding="$md"
        gap="$sm"
        testID={testID}
      >
        <Text size="$body" weight="semibold">
          {title}
        </Text>
        <Text size="$label">{description}</Text>
        <YStack gap="$xs" paddingTop="$xs">
          <Button variant="solid" onPress={accept.onPress} testID={accept.testID}>
            {accept.label}
          </Button>
          <Button variant="simple" onPress={dismiss.onPress} testID={dismiss.testID}>
            {dismiss.label}
          </Button>
        </YStack>
      </YStack>
    )
  }

  const { progress, steps, descriptions, action, next, previous, close } = props
  const icons = pagerIcons()
  return (
    <YStack
      backgroundColor="$backgroundSecondary"
      borderBottomWidth={1}
      borderColor="$bordersColor"
      testID={testID}
    >
      {progress === null ? null : <Progress value={progress} trackColor="$bordersColor" />}
      <YStack padding="$md" gap="$sm">
        <XStack alignItems="center" gap="$xs" minHeight={SIZE_SCALE.xl}>
          <Title title={title} />
          {next === undefined ? null : <PagerButton control={next} icon={icons.next} />}
          {previous === undefined ? null : <PagerButton control={previous} icon={icons.previous} />}
          {close === undefined ? null : <PagerButton control={close} icon="x" />}
        </XStack>
        <YStack gap="$xs">
          {steps.map((step) => (
            <StepRow key={step.testID} step={step} />
          ))}
        </YStack>
        {descriptions.map((description) => (
          <Text key={description} size="$label">
            {description}
          </Text>
        ))}
        <YStack paddingTop="$xs">
          <Button variant="solid" onPress={action.onPress} testID={action.testID}>
            {action.label}
          </Button>
        </YStack>
      </YStack>
    </YStack>
  )
}
