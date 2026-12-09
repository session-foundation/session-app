import { ELEMENT } from '@session/test-ids'
import type { ContextMenuEntry, IconName } from '@session/ui'

/** A context menu's action row, addressed by its id. */
export function menuRow(
  id: string,
  label: string,
  icon: IconName,
  rest: { onSelect: () => void; disabled?: boolean; destructive?: boolean },
): ContextMenuEntry {
  return { id, kind: 'action', label, icon, testID: ELEMENT.contextMenu.item(id), ...rest }
}

/** Spread on a row whose feature is not built: drawn, greyed, so the menu keeps legacy's order. */
export const NOT_BUILT = { disabled: true, onSelect: () => {} } as const
