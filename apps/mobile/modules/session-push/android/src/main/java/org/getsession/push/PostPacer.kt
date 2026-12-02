package org.getsession.push

import kotlin.math.ceil
import kotlin.math.max

/**
 * Spaces an app's notification posts so that Android takes every one. Past five a second it drops
 * an update without a word, twice over: the notification service keeps an estimate of the app's
 * rate from the posts it accepted, and from Android 16 the app's own `NotificationManager` keeps
 * one of its updates. Both are `RateEstimator`s, an estimate of the time between posts kept as
 * `0.7 * the last estimate + 0.3 * the time since the last post`, read before the post it judges
 * is counted.
 *
 * This keeps the same estimate over every post and holds a post until the time between posts
 * would be estimated at [MIN_GAP_MS] or more, which satisfies both. The service's estimate outlives
 * the process, so this one starts as if a burst had just ended as it was made: the first post then
 * waits up to [MIN_GAP_MS] / 0.3, under a second.
 */
internal class PostPacer(startMs: Long) {
  private var estimateMs = 0.0
  private var lastMs = startMs

  /** How long a post at [nowMs] waits, by `SystemClock.elapsedRealtime`: 0 to go now. */
  fun waitMs(nowMs: Long): Long {
    // The time since the last post that brings the estimate up to MIN_GAP_MS.
    val neededMs = (MIN_GAP_MS - ALPHA * estimateMs) / (1 - ALPHA)
    return max(0.0, ceil(neededMs - (nowMs - lastMs))).toLong()
  }

  /** Counts a post made at [nowMs], by `SystemClock.elapsedRealtime`. */
  fun posted(nowMs: Long) {
    estimateMs = ALPHA * estimateMs + (1 - ALPHA) * max(MIN_DT_MS, (nowMs - lastMs).toDouble())
    lastMs = nowMs
  }

  private companion object {
    /** Four posts a second, short of Android's five: a post reaches Android after this counts it. */
    const val MIN_GAP_MS = 250.0
    const val ALPHA = 0.7
    /** RateEstimator's floor on the time between two posts. */
    const val MIN_DT_MS = 0.5
  }
}
