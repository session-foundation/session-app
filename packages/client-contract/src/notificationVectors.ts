/**
 * What a notification says and which language's words it is written in, for every writer of
 * them: the shim's `notification_text` and `catalogue_code` in C++, which Android's push handler,
 * the iOS module and the notification extension all call, and desktop's `notificationText` in
 * TypeScript. Each is held to this table by a test that runs it against it.
 */

/** The words the vectors are written in, each its own, so a vector shows which one was used. */
export const NOTIFICATION_VECTOR_WORDS = {
  appName: 'Session',
  generic: 'GENERIC',
  request: 'REQUEST',
  attachments: 'ATTACHMENTS',
  image: 'IMAGE',
  voice: 'VOICE',
} as const

export interface NotificationTextVector {
  name: string
  kind: 'message' | 'request' | 'generic'
  sender?: string
  body?: string
  attachments: number
  /** The first attachment's kind, by its word's name. */
  attachment?: 'image' | 'voice'
  said: { title: string; body: string }
}

export const NOTIFICATION_TEXT_VECTORS: readonly NotificationTextVector[] = [
  {
    name: 'a message shows its sender and its text',
    kind: 'message',
    sender: 'Alice',
    body: 'hello',
    attachments: 0,
    said: { title: 'Alice', body: 'hello' },
  },
  {
    name: 'a message with text and a picture shows the text',
    kind: 'message',
    sender: 'Alice',
    body: 'look',
    attachments: 1,
    attachment: 'image',
    said: { title: 'Alice', body: 'look' },
  },
  {
    name: 'an empty text is still the text',
    kind: 'message',
    sender: 'Alice',
    body: '',
    attachments: 1,
    attachment: 'image',
    said: { title: 'Alice', body: '' },
  },
  {
    name: 'a message without text shows its attachment',
    kind: 'message',
    sender: 'Alice',
    attachments: 1,
    attachment: 'voice',
    said: { title: 'Alice', body: 'VOICE' },
  },
  {
    name: 'two attachments are several, whatever the first',
    kind: 'message',
    sender: 'Alice',
    attachments: 2,
    attachment: 'image',
    said: { title: 'Alice', body: 'ATTACHMENTS' },
  },
  {
    name: 'an attachment of no kind it can name is the generic text',
    kind: 'message',
    sender: 'Alice',
    attachments: 1,
    said: { title: 'Alice', body: 'GENERIC' },
  },
  {
    name: 'a message with its sender hidden shows the app name',
    kind: 'message',
    body: 'hello',
    attachments: 0,
    said: { title: 'Session', body: 'hello' },
  },
  {
    name: 'a message with everything hidden',
    kind: 'message',
    attachments: 0,
    said: { title: 'Session', body: 'GENERIC' },
  },
  {
    name: 'a request shows neither sender nor content',
    kind: 'request',
    sender: 'Mallory',
    body: 'buy now',
    attachments: 0,
    said: { title: 'Session', body: 'REQUEST' },
  },
  {
    name: 'anything else is the generic notification',
    kind: 'generic',
    attachments: 0,
    said: { title: 'Session', body: 'GENERIC' },
  },
]

/** Codes as the catalogue has them: some languages by region, some alone. */
export const CATALOGUE_VECTOR_CODES: readonly string[] = [
  'en',
  'es',
  'es-419',
  'fr',
  'hy-AM',
  'pt-BR',
  'pt-PT',
  'zh-CN',
  'zh-TW',
]

export interface CatalogueCodeVector {
  language: string
  region: string
  script: string
  code: string | null
}

export const CATALOGUE_CODE_VECTORS: readonly CatalogueCodeVector[] = [
  { language: 'en', region: 'AU', script: '', code: 'en' },
  { language: 'fr', region: 'CA', script: '', code: 'fr' },
  { language: 'pt', region: 'BR', script: '', code: 'pt-BR' },
  { language: 'pt', region: 'PT', script: '', code: 'pt-PT' },
  // Two regional variants and no plain one: neither is a better guess than the other.
  { language: 'pt', region: '', script: '', code: null },
  // The one regional variant stands for the language.
  { language: 'hy', region: '', script: '', code: 'hy-AM' },
  { language: 'es', region: 'MX', script: '', code: 'es-419' },
  { language: 'es', region: 'ES', script: '', code: 'es' },
  { language: 'es', region: '', script: '', code: 'es' },
  { language: 'zh', region: 'TW', script: '', code: 'zh-TW' },
  { language: 'zh', region: 'HK', script: '', code: 'zh-TW' },
  { language: 'zh', region: '', script: 'Hant', code: 'zh-TW' },
  { language: 'zh', region: 'CN', script: '', code: 'zh-CN' },
  { language: 'zh', region: 'SG', script: 'Hans', code: 'zh-CN' },
  { language: 'zh', region: '', script: '', code: 'zh-CN' },
  { language: 'xx', region: '', script: '', code: null },
]
