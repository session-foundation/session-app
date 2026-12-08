import { AccountIdPrefix } from '@session/basic-types'
import type { Conversation } from '@session/client'
import { tr } from '@session/localization'
import { tidyMenu, type ContextMenuEntry, type RowMenuAction } from '@session/ui'

import { menuRow } from './menuRow'

/** What each of a conversation row's menu entries does. */
export interface ConversationMenuActions {
  togglePin: () => void
  markRead: () => void
  markUnread: () => void
  copyAccountId: () => void
  /** Asks first: see `confirmDeleteConversation`. */
  deleteConversation: () => void
}

/** Whether the conversation reads as unread: a count, or a mark somebody set. */
function readsUnread(conversation: Conversation): boolean {
  return conversation.unreadCount > 0 || conversation.markedUnread
}

/**
 * A conversation row's context menu, in legacy Desktop's order: the pin, the account ID, the read
 * state, then what destroys.
 *
 * As in legacy, an entry is left out where it does not apply rather than drawn disabled: Copy
 * Account ID on a group or community, Delete Conversation anywhere but a one-to-one with somebody
 * else. One of Mark read and Mark unread, by whichever the row is not.
 */
export function conversationMenuEntries(
  conversation: Conversation,
  actions: ConversationMenuActions,
): ContextMenuEntry[] {
  const pinned = conversation.priority > 0
  const unread = readsUnread(conversation)
  const dm = conversation.kind === 'dm'
  const entries: (ContextMenuEntry | false)[] = [
    menuRow('pin', tr(pinned ? 'pinUnpin' : 'pin'), pinned ? 'pinOff' : 'pin', {
      onSelect: actions.togglePin,
    }),
    dm &&
      conversation.id.startsWith(AccountIdPrefix.standard) &&
      menuRow('copyAccountId', tr('accountIDCopy'), 'copy', { onSelect: actions.copyAccountId }),
    unread
      ? menuRow('markRead', tr('messageMarkRead'), 'mailOpen', { onSelect: actions.markRead })
      : menuRow('markUnread', tr('messageMarkUnread'), 'mail', { onSelect: actions.markUnread }),
    { id: 'destructive', kind: 'separator' },
    dm &&
      !conversation.noteToSelf &&
      menuRow('delete', tr('conversationsDelete'), 'trash', {
        onSelect: actions.deleteConversation,
        destructive: true,
      }),
  ]
  return tidyMenu(entries.filter((entry) => entry !== false))
}

const NO_ACTIONS: ConversationMenuActions = {
  togglePin: () => {},
  markRead: () => {},
  markUnread: () => {},
  copyAccountId: () => {},
  deleteConversation: () => {},
}

/** The menu's entries as a screen reader offers them on the row, in the same order. */
export function conversationRowActions(conversation: Conversation): RowMenuAction[] {
  return conversationMenuEntries(conversation, NO_ACTIONS).flatMap((entry) =>
    entry.kind === 'action' ? [{ id: entry.id, label: entry.label }] : [],
  )
}
