import { PENDING_COPY, tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { previewSample } from '#src/settings/notifications/choices'
import {
  MessageDeliveryContent,
  type MessageDeliveryContentProps,
} from '#src/settings/notifications/MessageDeliveryContent'
import { NotificationContentChoice } from '#src/settings/notifications/ContentChoice'
import { NotificationSoundChoice } from '#src/settings/notifications/SoundChoice'

import { renderScreen } from '../../support/render'

/** What a choice announces as its state. */
const checkedOf = (element: HTMLElement) => element.getAttribute('aria-checked')

function draw(overrides: Partial<MessageDeliveryContentProps> = {}): MessageDeliveryContentProps {
  const props: MessageDeliveryContentProps = {
    offers: [
      { mode: 'instant', unavailable: 'build' },
      { mode: 'always-connected', unavailable: null },
      { mode: 'periodic', unavailable: null },
    ],
    pushService: null,
    stored: 'always-connected',
    selected: 'always-connected',
    backgroundAllowed: false,
    backgroundRefreshOn: null,
    onSelect: vi.fn(),
    onBackgroundActivity: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  }
  renderScreen(<MessageDeliveryContent {...props} />)
  return props
}

describe('the Message delivery screen', () => {
  it('chooses a mode that can be used, and not one that cannot', () => {
    const props = draw()
    fireEvent.click(screen.getByTestId(ELEMENT.notificationSettings.deliveryOption('periodic')))
    expect(props.onSelect).toHaveBeenCalledWith('periodic')

    fireEvent.click(screen.getByTestId(ELEMENT.notificationSettings.deliveryOption('instant')))
    expect(props.onSelect).toHaveBeenCalledTimes(1)
  })

  it("offers Android's battery exemption only for the modes that run in the background", () => {
    const props = draw()
    fireEvent.click(screen.getByRole('switch', { name: tr('runAppBackground') }))
    expect(props.onBackgroundActivity).toHaveBeenCalledOnce()
    // One element each, so a driver addressing either finds only it.
    screen.getByTestId(ELEMENT.notificationSettings.backgroundActivity)
    screen.getByTestId(ELEMENT.notificationSettings.backgroundActivitySwitch)
  })

  it('leaves the battery exemption out for Instant and Only while open', () => {
    for (const selected of ['instant', 'while-open'] as const) {
      const { unmount } = renderScreen(
        <MessageDeliveryContent
          offers={[{ mode: selected, unavailable: null }]}
          pushService="google"
          stored={selected}
          selected={selected}
          backgroundAllowed={false}
          backgroundRefreshOn={null}
          onSelect={vi.fn()}
          onBackgroundActivity={vi.fn()}
          onOpenSettings={vi.fn()}
        />,
      )
      expect(
        screen.queryByTestId(ELEMENT.notificationSettings.backgroundActivity),
        selected,
      ).toBeNull()
      unmount()
    }
  })

  it('says what Background App Refresh being off costs the mode chosen', () => {
    draw({
      offers: [{ mode: 'periodic', unavailable: null }],
      selected: 'periodic',
      backgroundAllowed: null,
      backgroundRefreshOn: false,
    })
    expect(screen.getByText(PENDING_COPY.backgroundRefreshOffPeriodic)).toBeTruthy()
  })
})

describe('Preview Notification', () => {
  it('shows what a message notification shows with each content setting', () => {
    expect(previewSample('nameAndContent')).toEqual({
      title: tr('preview'),
      body: PENDING_COPY.previewNotificationBody,
    })
    expect(previewSample('nameOnly').title).toBe(tr('preview'))
    expect(previewSample('nameOnly').body).toBe("You've got a new message.")
    expect(previewSample('none').title).toBe(tr('appName'))
  })
})

describe('the Sound screen', () => {
  it('offers no sound as a choice of its own, and picks the sound pressed', () => {
    const onSelect = vi.fn()
    renderScreen(<NotificationSoundChoice selected="note" onSelect={onSelect} />)
    fireEvent.click(screen.getByTestId(ELEMENT.notificationSettings.soundOption('none')))
    expect(onSelect).toHaveBeenLastCalledWith('none')
    fireEvent.click(screen.getByTestId(ELEMENT.notificationSettings.soundOption('synth')))
    expect(onSelect).toHaveBeenLastCalledWith('synth')
  })

  it('announces each choice as a radio, with the one chosen checked', () => {
    draw({ stored: 'instant', selected: 'always-connected' })
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(3)
    expect(
      checkedOf(
        screen.getByTestId(ELEMENT.notificationSettings.deliveryOption('always-connected')),
      ),
    ).toBe('true')
    // The stored choice that cannot be used here is not the one announced.
    expect(
      checkedOf(screen.getByTestId(ELEMENT.notificationSettings.deliveryOption('instant'))),
    ).toBe('false')
    expect(
      checkedOf(screen.getByTestId(ELEMENT.notificationSettings.deliveryOption('periodic'))),
    ).toBe('false')
  })

  it('announces the content and sound choices as radios too', () => {
    const { unmount } = renderScreen(
      <NotificationContentChoice
        selected="nameOnly"
        canPreview={false}
        onSelect={vi.fn()}
        onPreview={vi.fn()}
      />,
    )
    expect(
      checkedOf(screen.getByTestId(ELEMENT.notificationSettings.contentOption('nameOnly'))),
    ).toBe('true')
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1)
    unmount()
    renderScreen(<NotificationSoundChoice selected="bamboo" onSelect={vi.fn()} />)
    expect(checkedOf(screen.getByTestId(ELEMENT.notificationSettings.soundOption('bamboo')))).toBe(
      'true',
    )
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1)
  })
})
