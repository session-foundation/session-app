import { routes, useNav } from '@session/app'
import type { Conversation, ConversationId } from '@session/client'
import { PENDING_COPY, tr } from '@session/localization'
import { useSessionActions } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { Button, ContextMenu, useModals, type MenuAnchor, type Modals } from '@session/ui'
import { useCallback, useLayoutEffect, useRef } from 'react'

import { conversationMenuEntries, type ConversationMenuActions } from './conversationMenuEntries'
import { conversationTitle } from './conversationTitle'
import { LocalizedText } from './LocalizedText'
import { useCopyWithToast } from './useCopyWithToast'

/**
 * How many conversations can be pinned at once.
 *
 * TODO: Session Pro lifts this limit, and the dialog at the limit offers Pro then. Both wait on the
 * app knowing whether the account has Pro, which nothing reports yet.
 */
const PINNED_CONVERSATIONS_LIMIT = 5

/** The priority a pin is stored as; libsession orders pinned rows by it, highest first. */
const PINNED_PRIORITY = 1

/** Which conversation's menu is open, and where. */
export interface ConversationMenuTarget {
  conversationId: ConversationId
  anchor: MenuAnchor
}

function DeleteActions({
  modals,
  id,
  onDelete,
}: {
  modals: Modals
  id: string
  onDelete: () => void
}) {
  return (
    <>
      <Button
        variant="ghost"
        fill
        borderRadius="$none"
        destructive
        testID={ELEMENT.conversationList.deleteConfirm}
        onPress={() => {
          modals.dismiss(id)
          onDelete()
        }}
      >
        {tr('delete')}
      </Button>
      <Button
        variant="ghost"
        fill
        borderRadius="$none"
        testID={ELEMENT.conversationList.deleteCancel}
        onPress={() => {
          modals.dismiss(id)
        }}
      >
        {tr('cancel')}
      </Button>
    </>
  )
}

/** Asks before deleting a conversation, naming who it is with, as legacy does. */
function confirmDeleteConversation(
  modals: Modals,
  conversation: Conversation,
  onDelete: () => void,
): void {
  const id = modals.present({
    kind: 'alert',
    testID: ELEMENT.conversationList.deleteDialog,
    showClose: false,
    initial: {
      title: tr('conversationsDelete'),
      render: () => (
        <LocalizedText
          text={tr('deleteConversationDescription', { name: conversationTitle(conversation) })}
          size="$body"
          textAlign="center"
        />
      ),
      footer: () => <DeleteActions modals={modals} id={id} onDelete={onDelete} />,
    },
  })
}

function OkayAction({ modals, id }: { modals: Modals; id: string }) {
  return (
    <Button
      variant="ghost"
      fill
      borderRadius="$none"
      testID={ELEMENT.conversationList.pinLimitOkay}
      onPress={() => {
        modals.dismiss(id)
      }}
    >
      {tr('okay')}
    </Button>
  )
}

/** Says the pins are full, in place of pinning another. */
function explainPinLimit(modals: Modals): void {
  const id = modals.present({
    kind: 'alert',
    testID: ELEMENT.conversationList.pinLimitDialog,
    showClose: false,
    initial: {
      title: tr('pinConversation'),
      render: () => (
        <LocalizedText
          text={PENDING_COPY.pinConversationLimit(PINNED_CONVERSATIONS_LIMIT)}
          size="$body"
          textAlign="center"
        />
      ),
      footer: () => <OkayAction modals={modals} id={id} />,
    },
  })
}

/**
 * What a conversation's menu entries do, for whichever conversation is asked about.
 *
 * The function keeps its identity while the list changes, so the rows it is handed to are not all
 * drawn again whenever one of them changes; it reads the list as it is when an entry is chosen.
 */
export function useConversationMenuActions(
  conversations: readonly Conversation[],
  openConversationId: string | undefined,
): (conversation: Conversation) => ConversationMenuActions {
  const actions = useSessionActions()
  const modals = useModals()
  const copy = useCopyWithToast()
  const nav = useNav()
  const latest = useRef({ conversations, openConversationId, copy })
  useLayoutEffect(() => {
    latest.current = { conversations, openConversationId, copy }
  })

  return useCallback(
    (conversation: Conversation): ConversationMenuActions => ({
      togglePin: () => {
        if (conversation.priority > 0) {
          void actions.setPriority(conversation.id, 0)
          return
        }
        const pinned = latest.current.conversations.filter((c) => c.priority > 0).length
        if (pinned >= PINNED_CONVERSATIONS_LIMIT) {
          explainPinLimit(modals)
          return
        }
        void actions.setPriority(conversation.id, PINNED_PRIORITY)
      },
      markRead: () => {
        void actions.markRead(conversation.id)
      },
      markUnread: () => {
        void actions.setMarkedUnread(conversation.id, true)
      },
      copyAccountId: () => {
        latest.current.copy(conversation.id)
      },
      deleteConversation: () => {
        confirmDeleteConversation(modals, conversation, () => {
          // Beside the list, the pane showing it would be left on a conversation that is gone.
          if (latest.current.openConversationId === conversation.id) nav.replace(routes.home())
          void actions.deleteConversation(conversation.id)
        })
      },
    }),
    [actions, modals, nav],
  )
}

/** The one context menu the conversation list has, on whichever row asked for it. */
export function ConversationListMenu({
  target,
  conversations,
  actionsFor,
  onClose,
}: {
  target: ConversationMenuTarget | null
  conversations: readonly Conversation[]
  actionsFor: (conversation: Conversation) => ConversationMenuActions
  onClose: () => void
}) {
  // A conversation that leaves the list while its menu is open closes the menu with it.
  const conversation =
    target === null ? undefined : conversations.find((c) => c.id === target.conversationId)
  return (
    <ContextMenu
      anchor={conversation === undefined || target === null ? null : target.anchor}
      entries={
        conversation === undefined
          ? []
          : conversationMenuEntries(conversation, actionsFor(conversation))
      }
      onDismiss={onClose}
      accessibilityLabel={conversation === undefined ? '' : conversationTitle(conversation)}
      backLabel={tr('back')}
      testIDs={ELEMENT.contextMenu}
    />
  )
}
