package org.getsession.push

import kotlin.math.ceil
import kotlin.math.max

/**
 * Spaces an app's notification posts so that Android takes every one. Past five a second it drops
 * an update without a word, twice over: the notification service keeps an estimate of the app's
 * rate from the posts it accepted, and from Android 16 the app's own `NotificationManager` keeps
 * one of its updates. Both are `RateEstimator`s, an estimate of the time between posts kept as
 * `a * the last estimate + (1 - a) * the time since the last post`, read before the post it judges
 * is counted. `a` is 0.7 from Android 15 and 0.8 before.
 *
 * This keeps both estimates over every post and holds a post until each would be [MIN_GAP_MS] or
 * more. The service's estimate outlives the process, so these start as if a burst had just ended
 * as it was made: the first post then waits up to [MIN_GAP_MS] / 0.2, a little over a second.
 */
internal class PostPacer(startMs: Long) {
  private val estimatesMs = DoubleArray(WEIGHTS.size)
  private var lastMs = startMs

  /** How long a post at [nowMs] waits, by `SystemClock.elapsedRealtime`: 0 to go now. */
  fun waitMs(nowMs: Long): Long {
    var neededMs = 0.0
    // The time since the last post that brings each estimate up to MIN_GAP_MS.
    for ((i, a) in WEIGHTS.withIndex())
      neededMs = max(neededMs, (MIN_GAP_MS - a * estimatesMs[i]) / (1 - a))
    return max(0.0, ceil(neededMs - (nowMs - lastMs))).toLong()
  }

  /** Counts a post made at [nowMs], by `SystemClock.elapsedRealtime`. */
  fun posted(nowMs: Long) {
    val sinceMs = max(MIN_DT_MS, (nowMs - lastMs).toDouble())
    for ((i, a) in WEIGHTS.withIndex()) estimatesMs[i] = a * estimatesMs[i] + (1 - a) * sinceMs
    lastMs = nowMs
  }

  private companion object {
    /**
     * Four posts a second, short of Android's five: a post reaches Android after this counts it.
     */
    const val MIN_GAP_MS = 250.0
    /** RateEstimator's weight on its last estimate: from Android 15, and before. */
    val WEIGHTS = doubleArrayOf(0.7, 0.8)
    /** RateEstimator's floor on the time between two posts. */
    const val MIN_DT_MS = 0.5
  }
}
