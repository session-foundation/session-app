import type { MouseEvent } from 'react'
import type { AccessibilityActionEvent, GestureResponderEvent } from 'react-native'
import { isWeb } from 'tamagui'

import type { MenuAnchor } from './contextMenuPlacement'
import { MENU_LONG_PRESS_MS } from './menuLongPress'
import { currentPageZoom } from './pageZoom'

/** One of a row's menu entries, as a screen reader offers it. */
export interface RowMenuAction {
  id: string
  label: string
}

/** What a list row spreads onto itself to have a context menu; see `rowMenuProps`. */
export interface RowMenuProps {
  onContextMenu?: (event: MouseEvent) => void
  onLongPress?: (event: GestureResponderEvent) => void
  delayLongPress?: number
}

/** What a row's accessible text spreads onto itself; see `rowMenuActions`. */
export interface RowMenuActionProps {
  accessibilityActions?: { name: string; label: string }[]
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void
}

/**
 * A list row's context menu, as props on the row itself rather than a `ContextMenuTarget` around
 * it, so a row mounts nothing more for having one: a right-click on the desktop and a long press
 * on native open it at the pointer or the finger. The keyboard's way in is the list's: see
 * `onRowMenu` on `List`.
 */
export function rowMenuProps(onOpen: (anchor: MenuAnchor) => void): RowMenuProps {
  if (isWeb) {
    return {
      onContextMenu: (event) => {
        event.preventDefault()
        // In the window's pixels, as `measureAnchor` reads them, placed inside the zoomed page.
        const zoom = currentPageZoom()
        onOpen({ kind: 'point', x: event.clientX / zoom, y: event.clientY / zoom })
      },
    }
  }
  return {
    delayLongPress: MENU_LONG_PRESS_MS,
    onLongPress: (event) => {
      onOpen({ kind: 'point', x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })
    },
  }
}

/**
 * A row's menu entries as accessibility actions, which run without the menu opening: a screen
 * reader cannot long-press. Native only, and spread on the text a screen reader lands on, since the
 * row itself is not one element: VoiceOver and TalkBack reach its words.
 */
export function rowMenuActions(
  actions: readonly RowMenuAction[],
  onAction: (id: string) => void,
): RowMenuActionProps {
  if (isWeb) return {}
  return {
    accessibilityActions: actions.map(({ id, label }) => ({ name: id, label })),
    onAccessibilityAction: (event) => {
      onAction(event.nativeEvent.actionName)
    },
  }
}
