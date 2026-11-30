import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import {
  CATALOGUE_CODE_VECTORS,
  CATALOGUE_VECTOR_CODES,
  NOTIFICATION_TEXT_VECTORS,
  NOTIFICATION_VECTOR_WORDS,
} from '@session/client-contract'
import { beforeAll, describe, expect, it } from 'vitest'

/**
 * The shim's notification rules, which every phone's notifications are written by, against the
 * vectors desktop's TypeScript is held to as well. Skipped when the addon has not been built.
 */
const addon = join(import.meta.dirname, '../build/Release/session_bridge_node.node')
const describeAddon = existsSync(addon) ? describe : describe.skip

interface NotificationRules {
  notificationText(notification: {
    kind: string
    sender?: string
    body?: string
    attachments: number
    words: {
      appName: string
      generic: string
      request: string
      attachments: string
      attachment?: string
    }
  }): { title: string; body: string }
  catalogueCode(
    language: string,
    region: string,
    script: string,
    codes: readonly string[],
  ): string | null
}

describeAddon('the shim notification rules', () => {
  let rules: NotificationRules
  beforeAll(() => {
    rules = createRequire(import.meta.url)(addon) as NotificationRules
  })

  it('say what each notification says', () => {
    for (const vector of NOTIFICATION_TEXT_VECTORS) {
      const { attachment, said, name, ...notification } = vector
      const words = {
        appName: NOTIFICATION_VECTOR_WORDS.appName,
        generic: NOTIFICATION_VECTOR_WORDS.generic,
        request: NOTIFICATION_VECTOR_WORDS.request,
        attachments: NOTIFICATION_VECTOR_WORDS.attachments,
        ...(attachment === undefined ? {} : { attachment: NOTIFICATION_VECTOR_WORDS[attachment] }),
      }
      expect(rules.notificationText({ ...notification, words }), name).toEqual(said)
    }
  })

  it('match a device language to the catalogue', () => {
    for (const { language, region, script, code } of CATALOGUE_CODE_VECTORS)
      expect(
        rules.catalogueCode(language, region, script, CATALOGUE_VECTOR_CODES),
        `${language}-${region}-${script}`,
      ).toBe(code)
  })
})
