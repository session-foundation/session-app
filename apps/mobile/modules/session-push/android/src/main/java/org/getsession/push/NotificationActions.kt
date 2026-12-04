package org.getsession.push

import android.app.Notification
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.os.PersistableBundle
import android.util.Log

/**
 * Mark read and Reply on a message's notification: libsession does the work through the bridge,
 * on the app's own Client when it is open and on one of its own otherwise ([PushNative.act]).
 */
internal object NotificationActions {
  private const val TAG = "SessionPush"
  const val MARK_READ = "org.getsession.push.MARK_READ"
  const val REPLY = "org.getsession.push.REPLY"
  const val EXTRA_CONVERSATION = "conversation"
  /** The newest message the notification showed when the action was pressed. */
  const val EXTRA_ANSWERED = "answered"
  const val REPLY_KEY = "reply"

  /**
   * Adds both to [conversation]'s notification, whose newest message is [answered]. Posting the
   * notification again replaces the two, so they always name the newest message it shows.
   */
  fun add(
      context: Context,
      builder: Notification.Builder,
      conversation: String,
      answered: String,
  ) {
    val markRead =
        Notification.Action.Builder(
                null as Icon?,
                PushStrings.get(context, "markRead"),
                intent(context, MARK_READ, conversation, answered, mutable = false),
            )
            .build()
    val input = RemoteInput.Builder(REPLY_KEY).setLabel(PushStrings.get(context, "reply")).build()
    val reply =
        Notification.Action.Builder(
                null as Icon?,
                PushStrings.get(context, "reply"),
                // Mutable: the system writes the typed reply into it.
                intent(context, REPLY, conversation, answered, mutable = true),
            )
            .addRemoteInput(input)
            .build()
    builder.addAction(markRead).addAction(reply)
  }

  private fun intent(
      context: Context,
      action: String,
      conversation: String,
      answered: String,
      mutable: Boolean,
  ): PendingIntent {
    val intent =
        Intent(context, NotificationActionReceiver::class.java)
            .setAction(action)
            .putExtra(EXTRA_CONVERSATION, conversation)
            .putExtra(EXTRA_ANSWERED, answered)
    val flags =
        PendingIntent.FLAG_UPDATE_CURRENT or
            (if (mutable) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE)
    return PendingIntent.getBroadcast(context, (action + conversation).hashCode(), intent, flags)
  }

  /**
   * Carries out an action [NotificationActionJob] was given: runs on a thread of its own, since it
   * may block for the whole of [PushNative.act]'s deadline.
   */
  fun handle(context: Context, conversation: String, answered: String, reply: String?) {
    val db = PushMessages.database(context)
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    // A reply leaves the conversation unread while a message newer than the one answered is
    // showing, so that one can be answered in turn. Mark read is for all the notification shows.
    val markRead = reply == null || !PushMessages.showsNewer(manager, conversation, answered)
    val outcome = PushNative.act(conversation, reply, markRead, db.path, db.key, db.netid)
    val done = outcome.done
    Log.i(TAG, "notification action ${if (reply == null) "mark read" else "reply"}: " +
        if (done) "done" else "not done")
    if (done && reply != null) {
      // Before the rest: Android 15 ignores a cancel of a notification just replied to until the
      // app has updated it, which these do.
      if (!PushMessages.answered(context, manager, conversation, answered))
        PushMessages.dismissAfterReply(context, manager, conversation)
    } else if (done) {
      PushMessages.cancel(manager, conversation)
    } else if (reply != null) {
      // The reply box would otherwise spin for ever: say it did not go, and keep what it showed.
      PushMessages.replyFailed(context, manager, conversation)
    }
    // Here rather than left to the app: a process woken only for this may be frozen again before
    // the app's own refresh would run.
    if (done) PushMessages.remove(context, outcome.stale.toList())
    PushMessages.awaitShown()
  }
}

/**
 * Where a notification's action arrives. A notification's broadcast must be over in about ten
 * seconds, and a reply can take longer to reach the swarm, so this only reads the action, the typed
 * reply included, and leaves the work to [NotificationActionJob].
 */
class NotificationActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val conversation = intent.getStringExtra(NotificationActions.EXTRA_CONVERSATION) ?: return
    val answered = intent.getStringExtra(NotificationActions.EXTRA_ANSWERED) ?: return
    val reply =
        if (intent.action == NotificationActions.REPLY)
            RemoteInput.getResultsFromIntent(intent)
                ?.getCharSequence(NotificationActions.REPLY_KEY)
                ?.toString()
        else null
    if (intent.action == NotificationActions.REPLY && reply.isNullOrBlank()) return
    NotificationActionJob.schedule(context, conversation, answered, reply)
  }
}

/** Runs a notification's action, which a broadcast has no time for: see the receiver. */
class NotificationActionJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    val extras = params.extras
    val conversation = extras.getString(NotificationActions.EXTRA_CONVERSATION)
    val answered = extras.getString(NotificationActions.EXTRA_ANSWERED)
    if (conversation == null || answered == null) return false
    val reply = extras.getString(NotificationActions.REPLY_KEY)
    Thread {
          try {
            NotificationActions.handle(applicationContext, conversation, answered, reply)
          } finally {
            jobFinished(params, false)
          }
        }
        .start()
    return true
  }

  // Not run again if stopped: a mark read happens on the next open anyway, and a reply sent twice
  // would be worse than one left to be typed again.
  override fun onStopJob(params: JobParameters): Boolean = false

  companion object {
    fun schedule(context: Context, conversation: String, answered: String, reply: String?) {
      val extras =
          PersistableBundle().apply {
            putString(NotificationActions.EXTRA_CONVERSATION, conversation)
            putString(NotificationActions.EXTRA_ANSWERED, answered)
            if (reply != null) putString(NotificationActions.REPLY_KEY, reply)
          }
      val job =
          JobInfo.Builder(
                  (conversation + answered + (reply ?: "")).hashCode(),
                  ComponentName(context, NotificationActionJob::class.java),
              )
              .setExtras(extras)
              // Run now, as the person is waiting on the notification.
              .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setExpedited(true) }
              .build()
      context.getSystemService(JobScheduler::class.java)?.schedule(job)
    }
  }
}
