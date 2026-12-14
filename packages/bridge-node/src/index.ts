import { createRequire } from 'node:module'

import type {
  AttachmentMedia,
  AttachmentThumbhash,
  AttachmentRef,
  BridgeTransport,
  DecodePlan,
  DecodePlanner,
  Frame,
  MediaSource,
  Request,
} from '@session/client'
import type { SessionBridgeOptions } from '@session/bridge-types'

/**
 * The shared open options, minus the one the addon takes differently.
 *
 * N-API hands a Uint8Array straight to C++, so there is no reason to make the main process
 * hex-encode a key for a call inside its own process - that is the only field that differs from
 * what the Nitro bridge is given.
 */
export interface NodeBridgeOptions extends Omit<SessionBridgeOptions, 'rawKeyHex'> {
  /**
   * The 32-byte database key. libsession accepts one but neither derives nor stores it, which
   * is why the app has a secure-storage port at all: generate once at first boot, keep it in
   * the OS keyring, and never let it reach the renderer.
   */
  rawKey?: Uint8Array
  /**
   * Whether a database created now keeps SQLite's header in plaintext. Only iOS turns it on;
   * desktop and Android leave it off. An existing database opens as it was made either way.
   */
  plaintextHeaderWhenNew?: boolean
  /** Overrides where the addon is loaded from. `SESSION_BRIDGE_ADDON` does the same. */
  addonPath?: string
}

interface NativeBridge {
  call(request: Request): void
  fetchMedia(messageId: number, index: number): Promise<AttachmentMedia>
  fetchThumbhash(messageId: number, index: number): Promise<AttachmentThumbhash>
  fetchThumbnail(messageId: number, index: number): Promise<Uint8Array>
  fetchRendition(messageId: number, index: number): Promise<AttachmentMedia>
  fetchStagedThumbnail(path: string): Promise<Uint8Array>
  close(): void
}

/** The transport, plus what does not go over it: the media, and how to draw it. */
export type NodeBridgeTransport = BridgeTransport & MediaSource & DecodePlanner

interface Addon {
  SessionBridge: new (
    options: Omit<NodeBridgeOptions, 'addonPath'>,
    onFrame: (frame: Frame) => void,
  ) => NativeBridge
  planDecode: (bytes: Uint8Array) => DecodePlan
  rekeyDatabase: (dbPath: string, from: DatabaseKey, to: DatabaseKey) => Promise<void>
  databaseOpensWith: (dbPath: string, key: DatabaseKey) => Promise<boolean>
}

/** What a database opens with: the random key kept in the OS keyring, or the person's password. */
export type DatabaseKey = { rawKey: Uint8Array } | { password: string }

/** The rejection's code when the key a rekey was asked to open with does not open the database. */
export const WRONG_DATABASE_KEY = 'wrongKey'

const require = createRequire(import.meta.url)

function loadAddon(explicitPath: string | undefined): Addon {
  // Resolved rather than imported, so a bundler cannot try to follow it: the addon is a
  // platform binary that has to be found at runtime wherever the app was installed.
  const path =
    explicitPath ??
    process.env['SESSION_BRIDGE_ADDON'] ??
    require.resolve('@session/bridge-node/addon')
  return require(path) as Addon
}

/**
 * Changes the key of the database at `dbPath` from `from` to `to`, off the main thread.
 *
 * **Only with no bridge open on it**: close the bridge first and open a new one on `to` after.
 * Rejects with `code: WRONG_DATABASE_KEY` when `from` does not open it, having changed nothing.
 * Cut off part way, the database still opens with `from`, so keep that until this resolves.
 */
export function rekeyDatabase(
  dbPath: string,
  from: DatabaseKey,
  to: DatabaseKey,
  addonPath?: string,
): Promise<void> {
  return loadAddon(addonPath).rekeyDatabase(dbPath, from, to)
}

/**
 * Whether `key` opens the database at `dbPath`, for finding which key an interrupted rekey left in
 * force. False where there is none, and creates nothing. As slow as an unlock for a password.
 */
export function databaseOpensWith(
  dbPath: string,
  key: DatabaseKey,
  addonPath?: string,
): Promise<boolean> {
  return loadAddon(addonPath).databaseOpensWith(dbPath, key)
}

/**
 * The bridge, backed by the real libsession.
 *
 * Runs in the Electron main process: Core owns its own threads, so nothing here blocks, and the
 * main process already owns the things the bridge needs - the key in safeStorage, the user data
 * directory, and the shutdown that has to close the database. The renderer never sees this, only
 * the frames it produces.
 */
export function createNodeBridgeTransport(options: NodeBridgeOptions): NodeBridgeTransport {
  const { addonPath, ...init } = options
  const { SessionBridge, planDecode } = loadAddon(addonPath)

  // Frames produced between construction and setSink would otherwise be dropped: libsession
  // publishes the initial state as the Client is built, which is before any caller can have
  // subscribed.
  let sink: ((frame: Frame) => void) | null = null
  const pending: Frame[] = []

  function deliver(frame: Frame): void {
    if (sink) sink(frame)
    else pending.push(frame)
  }

  const bridge = new SessionBridge(init, deliver)

  let closed = false

  return {
    send(request: Request): void {
      if (closed) return
      try {
        bridge.call(request)
      } catch (error) {
        // The addon could not read the request, so the shim never saw it. Answered the way any
        // other failed request is, on the stream, rather than thrown at whoever forwarded it.
        // The id is read defensively: `request` is renderer input and need not be an object.
        const message = error instanceof Error ? error.message : String(error)
        const id: unknown = (request as { id?: unknown } | null | undefined)?.id
        if (typeof id !== 'number') return
        deliver({ type: 'response', response: { id, error: message } })
      }
    },

    fetchMedia({ messageId, index }: AttachmentRef): Promise<AttachmentMedia> {
      if (closed) return Promise.reject(new Error('the bridge is closed'))
      return bridge.fetchMedia(messageId, index)
    },

    fetchThumbhash({ messageId, index }: AttachmentRef): Promise<AttachmentThumbhash> {
      if (closed) return Promise.reject(new Error('the bridge is closed'))
      return bridge.fetchThumbhash(messageId, index)
    },

    fetchThumbnail({ messageId, index }: AttachmentRef): Promise<Uint8Array> {
      if (closed) return Promise.reject(new Error('the bridge is closed'))
      return bridge.fetchThumbnail(messageId, index)
    },

    fetchRendition({ messageId, index }: AttachmentRef): Promise<AttachmentMedia> {
      if (closed) return Promise.reject(new Error('the bridge is closed'))
      return bridge.fetchRendition(messageId, index)
    },

    fetchStagedThumbnail(path: string): Promise<Uint8Array> {
      if (closed) return Promise.reject(new Error('the bridge is closed'))
      return bridge.fetchStagedThumbnail(path)
    },

    // A rule rather than a call into the bridge, so it answers after a close too.
    planDecode,

    setSink(onFrame: (frame: Frame) => void): void {
      sink = onFrame
      const buffered = pending.splice(0, pending.length)
      for (const frame of buffered) onFrame(frame)
    },

    close(): void {
      if (closed) return
      closed = true
      sink = null
      bridge.close()
    },
  }
}
