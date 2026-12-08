import { AccountIdPrefix } from '@session/basic-types'
import type { Conversation } from '@session/client'
import { tr } from '@session/localization'
import { tidyMenu, type ContextMenuEntry, type RowMenuAction } from '@session/ui'

import { menuRow, NOT_BUILT } from './menuRow'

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
 * A conversation row's context menu, in legacy Desktop's order: the pin, what copies, the
 * notifications and the read state, the contact, then what destroys.
 *
 * As in legacy, an entry is left out where it does not apply to the kind of conversation: Copy
 * Account ID on a group or community, Delete Conversation anywhere but a one-to-one with somebody
 * else. One of Mark read and Mark unread, by whichever the row is not. An entry that applies but
 * whose feature is not built is drawn disabled rather than hidden, as the message menu does.
 *
 * TODO: Delete Group in place of Leave Group for a group's only admin, once a conversation carries
 * our role in its group; legacy offers whichever applies.
 */
export function conversationMenuEntries(
  conversation: Conversation,
  actions: ConversationMenuActions,
): ContextMenuEntry[] {
  const pinned = conversation.priority > 0
  const unread = readsUnread(conversation)
  const dm = conversation.kind === 'dm'
  const contact = dm && !conversation.noteToSelf
  const community = conversation.kind === 'community'
  const entries: (ContextMenuEntry | false)[] = [
    menuRow('pin', tr(pinned ? 'pinUnpin' : 'pin'), pinned ? 'pinOff' : 'pin', {
      onSelect: actions.togglePin,
    }),
    community && menuRow('copyCommunityUrl', tr('communityUrlCopy'), 'copy', NOT_BUILT),
    dm &&
      conversation.id.startsWith(AccountIdPrefix.standard) &&
      menuRow('copyAccountId', tr('accountIDCopy'), 'copy', { onSelect: actions.copyAccountId }),
    !conversation.noteToSelf &&
      menuRow('notifications', tr('sessionNotifications'), 'volume', NOT_BUILT),
    unread
      ? menuRow('markRead', tr('messageMarkRead'), 'mailOpen', { onSelect: actions.markRead })
      : menuRow('markUnread', tr('messageMarkUnread'), 'mail', { onSelect: actions.markUnread }),
    contact && menuRow('nickname', tr('nicknameSet'), 'userRoundPen', NOT_BUILT),
    contact && menuRow('userDetails', tr('contactUserDetails'), 'info', NOT_BUILT),
    conversation.noteToSelf && menuRow('hideNoteToSelf', tr('noteToSelfHide'), 'eyeOff', NOT_BUILT),
    community && menuRow('invite', tr('membersInvite'), 'userRoundPlus', NOT_BUILT),
    { id: 'destructive', kind: 'separator' },
    contact &&
      menuRow('block', tr(conversation.blocked ? 'blockUnblock' : 'block'), 'userRoundX', {
        ...NOT_BUILT,
        destructive: true,
      }),
    contact &&
      menuRow('delete', tr('conversationsDelete'), 'trash', {
        onSelect: actions.deleteConversation,
        destructive: true,
      }),
    contact &&
      menuRow('deleteContact', tr('contactDelete'), 'trash', { ...NOT_BUILT, destructive: true }),
    community &&
      menuRow('leaveCommunity', tr('communityLeave'), 'logOut', {
        ...NOT_BUILT,
        destructive: true,
      }),
    conversation.kind === 'group' &&
      menuRow('leaveGroup', tr('groupLeave'), 'logOut', { ...NOT_BUILT, destructive: true }),
    menuRow('clearMessages', tr('clearMessages'), 'trash', { ...NOT_BUILT, destructive: true }),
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

/**
 * The menu's live entries as a screen reader offers them on the row, in the same order: an action
 * that does nothing is not one to offer.
 */
export function conversationRowActions(conversation: Conversation): RowMenuAction[] {
  return conversationMenuEntries(conversation, NO_ACTIONS).flatMap((entry) =>
    entry.kind === 'action' && entry.disabled !== true
      ? [{ id: entry.id, label: entry.label }]
      : [],
  )
}
