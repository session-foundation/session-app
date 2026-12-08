import type { Conversation } from '@session/client'
import { tr } from '@session/localization'
import type { ContextMenuEntry } from '@session/ui'
import { describe, expect, it, vi } from 'vitest'

import { conversationMenuEntries, conversationRowActions } from '#src/conversationMenuEntries'

const STANDARD = `05${'a'.repeat(64)}`

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: STANDARD,
    kind: 'dm',
    displayName: 'Alice',
    lastActivity: 1,
    priority: 0,
    unreadCount: 0,
    markedUnread: false,
    request: false,
    awaitingApproval: false,
    noteToSelf: false,
    blocked: false,
    ...overrides,
  }
}

function actions() {
  return {
    togglePin: vi.fn(),
    markRead: vi.fn(),
    markUnread: vi.fn(),
    copyAccountId: vi.fn(),
    deleteConversation: vi.fn(),
  }
}

/** Each row by its id, separators as `|`. */
function shape(entries: readonly ContextMenuEntry[]): string[] {
  return entries.map((entry) => (entry.kind === 'separator' ? '|' : entry.id))
}

function labelOf(entries: readonly ContextMenuEntry[], id: string): string | undefined {
  const entry = entries.find((candidate) => candidate.id === id)
  return entry?.kind === 'action' ? entry.label : undefined
}

describe('a conversation row’s context menu', () => {
  it('offers on a read one-to-one, in legacy Desktop’s order', () => {
    expect(shape(conversationMenuEntries(conversation(), actions()))).toEqual([
      'pin',
      'copyAccountId',
      'notifications',
      'markUnread',
      'nickname',
      'userDetails',
      '|',
      'block',
      'delete',
      'deleteContact',
      'clearMessages',
    ])
  })

  it('offers Mark read where the row reads unread, by its count or by its mark', () => {
    for (const unread of [{ unreadCount: 2 }, { markedUnread: true }]) {
      const ids = shape(conversationMenuEntries(conversation(unread), actions()))
      expect(ids).toContain('markRead')
      expect(ids).not.toContain('markUnread')
    }
  })

  it('says Unpin on a pinned row, and pins and unpins through the same action', () => {
    const run = actions()
    const entries = conversationMenuEntries(conversation({ priority: 1 }), run)
    expect(labelOf(entries, 'pin')).toBe(tr('pinUnpin'))
    expect(labelOf(conversationMenuEntries(conversation(), run), 'pin')).toBe(tr('pin'))
    const pin = entries.find((entry) => entry.id === 'pin')
    if (pin?.kind !== 'action') throw new Error('no pin')
    pin.onSelect()
    expect(run.togglePin).toHaveBeenCalledOnce()
  })

  it('offers each kind of conversation only what applies to it', () => {
    const groupId = `03${'b'.repeat(64)}`
    expect(
      shape(conversationMenuEntries(conversation({ id: groupId, kind: 'group' }), actions())),
    ).toEqual(['pin', 'notifications', 'markUnread', '|', 'leaveGroup', 'clearMessages'])
    expect(
      shape(conversationMenuEntries(conversation({ id: groupId, kind: 'community' }), actions())),
    ).toEqual([
      'pin',
      'copyCommunityUrl',
      'notifications',
      'markUnread',
      'invite',
      '|',
      'leaveCommunity',
      'clearMessages',
    ])
    // Your own account: its ID can be copied, but there is nobody to block or delete.
    expect(shape(conversationMenuEntries(conversation({ noteToSelf: true }), actions()))).toEqual([
      'pin',
      'copyAccountId',
      'markUnread',
      'hideNoteToSelf',
      '|',
      'clearMessages',
    ])
  })

  it('draws what is not built disabled, and only that', () => {
    const live = ['pin', 'copyAccountId', 'markUnread', 'delete']
    for (const entry of conversationMenuEntries(conversation(), actions())) {
      if (entry.kind !== 'action') continue
      expect({ id: entry.id, disabled: entry.disabled === true }).toEqual({
        id: entry.id,
        disabled: !live.includes(entry.id),
      })
    }
  })

  it('says Unblock on a blocked contact', () => {
    const entries = conversationMenuEntries(conversation({ blocked: true }), actions())
    expect(labelOf(entries, 'block')).toBe(tr('blockUnblock'))
  })

  it('marks Delete as destroying something', () => {
    const del = conversationMenuEntries(conversation(), actions()).find(
      (entry) => entry.id === 'delete',
    )
    expect(del).toMatchObject({ kind: 'action', destructive: true })
  })

  it('gives a screen reader the same actions in the same order', () => {
    expect(conversationRowActions(conversation({ unreadCount: 1 }))).toEqual([
      { id: 'pin', label: tr('pin') },
      { id: 'copyAccountId', label: tr('accountIDCopy') },
      { id: 'markRead', label: tr('messageMarkRead') },
      { id: 'delete', label: tr('conversationsDelete') },
    ])
  })
})
