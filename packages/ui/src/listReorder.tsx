import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react'
import { Easing, View, type FlatListProps } from 'react-native'
import { useTheme } from 'tamagui'

import { usePaneSurface } from './paneSurface'
import { useReducedMotion } from './useReducedMotion'

/** About as long as a table's own row move on iOS and Android. */
const DURATION_MS = 250

/**
 * The furthest a row starts from its new place, in rows. A conversation pinned from far down the
 * list enters from about a screen below rather than crossing the whole list in a quarter-second,
 * which would read as a flash.
 */
const MAX_TRAVEL_ROWS = 12

/**
 * A slide whose first frames come further apart than this, on average, is not smooth enough to
 * keep: about 40 frames a second.
 */
const SLOW_FRAME_MS = 25

/**
 * Frame gaps longer than this mean nothing is being drawn at all (a hidden window, an app in the
 * background), which says nothing about how fast the device draws.
 */
const NOT_DRAWING_MS = 250

/** How many slides may stutter before the rest of this run of the app stops sliding. */
const SLOW_SLIDES_ALLOWED = 2

/**
 * Slides that were cut short for drawing too slowly. Module state rather than the store: it is a
 * fact about this device's speed, not about the app, and it lasts exactly as long as the process.
 */
let slowSlides = 0

/** `Easing.cubic` as a plain function, which the lint will take unbound. */
const cubic = (t: number) => t * t * t
const ease = Easing.inOut(cubic)

interface Reorder {
  /**
   * Set by the slide's first frame rather than when the new order arrives: committing the
   * reordered list can take several frames, and a clock started before it would spend them with
   * nothing moving.
   */
  startedMs: number | undefined
  /** Where each moving row starts, relative to its new place. */
  offsetsPx: ReadonlyMap<string, number>
}

interface CellMotion {
  /** The style a moving cell adds to its own, or undefined for one that stays put. */
  styleFor: (key: string) => object | undefined
}

const ReorderContext = createContext<CellMotion | null>(null)

type CellProps = ComponentProps<NonNullable<FlatListProps<unknown>['CellRendererComponent']>>

/**
 * Stands in for the view `FlatList` already wraps each row in, so it adds no view of its own, and
 * a row at rest pays one context read for it. The row inside is the element the list already
 * made, so a frame of the slide redraws this view and not the row.
 */
function ReorderCell({ cellKey, item: _item, index: _index, style, ...rest }: CellProps) {
  const moving = useContext(ReorderContext)?.styleFor(cellKey)
  return <View {...rest} style={moving === undefined ? style : [style, moving]} />
}

function progress(reorder: Reorder, nowMs: number): number {
  if (reorder.startedMs === undefined) return 0
  return ease(Math.min(1, Math.max(0, (nowMs - reorder.startedMs) / DURATION_MS)))
}

/**
 * Where each row of `next` starts so that it appears where it was in `previous`. A row still
 * moving from an earlier reorder starts from wherever that one had taken it, so a second change
 * mid-slide carries on rather than jumping.
 */
function offsetsBetween<T>(
  previous: readonly T[],
  next: readonly T[],
  keyOf: (item: T, index: number) => string,
  rowPx: number,
  running: Reorder | null,
  nowMs: number,
): Map<string, number> {
  const was = new Map<string, number>()
  previous.forEach((item, index) => was.set(keyOf(item, index), index))
  const left = running === null ? 0 : 1 - progress(running, nowMs)
  const offsets = new Map<string, number>()
  next.forEach((item, index) => {
    const key = keyOf(item, index)
    const from = was.get(key)
    const rows =
      from === undefined ? 0 : Math.max(-MAX_TRAVEL_ROWS, Math.min(MAX_TRAVEL_ROWS, from - index))
    const offsetPx = rows * rowPx + (running?.offsetsPx.get(key) ?? 0) * left
    if (Math.abs(offsetPx) >= 0.5) offsets.set(key, offsetPx)
  })
  return offsets
}

interface ReorderFramesProps {
  reorder: Reorder | null
  rowPx: number
  ground: string | undefined
  onDone: (reorder: Reorder) => void
  children: ReactNode
}

/**
 * Holds the frame clock, so a frame redraws this and the cells that read it, never the list: the
 * `FlatList` it wraps is the same element from one frame to the next.
 */
function ReorderFrames({ reorder, rowPx, ground, onDone, children }: ReorderFramesProps) {
  const [nowMs, setNowMs] = useState(0)

  useEffect(() => {
    if (reorder === null) return
    let frame = 0
    let lastMs: number | undefined
    const gapsMs: number[] = []
    const tick = () => {
      const now = Date.now()
      reorder.startedMs ??= now
      if (lastMs !== undefined) gapsMs.push(now - lastMs)
      lastMs = now
      // Judged on the first two gaps, so a slow device stutters for two frames and then lands.
      if (gapsMs.length === 2) {
        const [first = 0, second = 0] = gapsMs
        const averageMs = (first + second) / 2
        if (averageMs > NOT_DRAWING_MS) {
          onDone(reorder)
          return
        }
        if (averageMs > SLOW_FRAME_MS) {
          slowSlides++
          onDone(reorder)
          return
        }
      }
      if (now - reorder.startedMs >= DURATION_MS) {
        onDone(reorder)
        return
      }
      setNowMs(now)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [reorder, onDone])

  const motion = useMemo<CellMotion | null>(() => {
    if (reorder === null) return null
    const left = 1 - progress(reorder, nowMs)
    return {
      styleFor: (key) => {
        const offsetPx = reorder.offsetsPx.get(key)
        if (offsetPx === undefined) return undefined
        return {
          transform: [{ translateY: offsetPx * left }],
          // The row travelling furthest is the one that was moved; the rest make way for it.
          zIndex: 1 + Math.round(Math.abs(offsetPx) / rowPx),
          ...(ground === undefined ? {} : { backgroundColor: ground }),
        }
      },
    }
  }, [reorder, nowMs, rowPx, ground])

  return <ReorderContext.Provider value={motion}>{children}</ReorderContext.Provider>
}

export interface ReorderMotion {
  /** Spread on the `FlatList`. */
  listProps: { CellRendererComponent: typeof ReorderCell } | Record<string, never>
  /** Wraps the `FlatList`, so its cells can read the motion. */
  wrap: (list: ReactElement) => ReactElement
}

/**
 * Slides rows from where they were to where they are when the list's order changes, as a pin or a
 * new message moves a conversation to the top.
 *
 * Only for rows of one fixed height: that is what makes a row's old place its old index times the
 * height, so nothing is measured. Off under the system's reduce-motion setting.
 *
 * **A device too slow to slide smoothly stops sliding.** A slide whose first frames come slower
 * than about 40 a second lands at once, and after two of those the rest of this run does not
 * slide: a jump reads better than a stutter.
 *
 * **Driven a frame at a time from JavaScript**, not by an animated value: an animated view sets
 * itself up on mount, and every cell would pay that for a slide few of them ever make.
 *
 * **A moving row is filled with the pane's ground and drawn above the rows it passes.** Rows are
 * transparent, so a row sliding over its neighbours would otherwise show their text through its
 * own.
 */
export function useReorderMotion<T>(
  data: readonly T[],
  keyOf: (item: T, index: number) => string,
  rowPx: number | undefined,
  enabled: boolean,
): ReorderMotion {
  const reduced = useReducedMotion()
  const active = enabled && rowPx !== undefined && !reduced && slowSlides < SLOW_SLIDES_ALLOWED
  const surface = usePaneSurface()
  const theme = useTheme()
  const ground = (
    surface === '$backgroundPrimary' ? theme.backgroundPrimary : theme.backgroundSecondary
  )?.val as string | undefined
  const [shown, setShown] = useState(data)
  const [reorder, setReorder] = useState<Reorder | null>(null)

  // Worked out while rendering, so the first frame with the new order already draws each row in
  // its old place.
  if (data !== shown) {
    setShown(data)
    if (active && shown.length > 0) {
      const offsetsPx = offsetsBetween(shown, data, keyOf, rowPx, reorder, Date.now())
      setReorder(offsetsPx.size === 0 ? null : { startedMs: undefined, offsetsPx })
    } else if (reorder !== null) {
      setReorder(null)
    }
  }

  const onDone = useCallback((finished: Reorder) => {
    setReorder((current) => (current === finished ? null : current))
  }, [])

  if (!enabled || rowPx === undefined) return { listProps: {}, wrap: (list) => list }
  return {
    listProps: { CellRendererComponent: ReorderCell },
    wrap: (list) => (
      <ReorderFrames reorder={reorder} rowPx={rowPx} ground={ground} onDone={onDone}>
        {list}
      </ReorderFrames>
    ),
  }
}
