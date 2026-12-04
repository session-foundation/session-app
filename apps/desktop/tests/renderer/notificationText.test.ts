import { NOTIFICATION_TEXT_VECTORS, NOTIFICATION_VECTOR_WORDS } from '@session/client-contract'
import { describe, expect, it } from 'vitest'

import { notificationText } from '#src/renderer/notificationText'

describe("desktop's notification text", () => {
  it('says what the phones say, by the same vectors', () => {
    // Desktop is told of messages and requests only: the generic one is a push's.
    for (const vector of NOTIFICATION_TEXT_VECTORS) {
      if (vector.kind === 'generic') continue
      const notification = {
        kind: vector.kind,
        attachments: vector.attachments,
        ...(vector.sender === undefined ? {} : { sender: vector.sender }),
        ...(vector.body === undefined ? {} : { body: vector.body }),
        ...(vector.attachment === undefined ? {} : { attachment: vector.attachment }),
      }
      expect(notificationText(notification, NOTIFICATION_VECTOR_WORDS), vector.name).toEqual(
        vector.said,
      )
    }
  })
})
