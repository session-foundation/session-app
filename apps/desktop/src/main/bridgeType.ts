import type { BridgeTransport, DecodePlanner, MediaSource } from '@session/client'

/** What main serves the renderer from: the frames, the media scheme and the decode plans. */
export type Bridge = BridgeTransport & MediaSource & DecodePlanner
