package org.getsession.push

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import java.io.File
import java.util.concurrent.Executors
import org.getsession.databasekey.DatabaseKeyStore

/**
 * Where every push service's deliveries arrive, as the push server's key/value payload: handed to
 * libsession, and whatever it decides to show posted.
 *
 * Runs on the push service's own thread, which may block: FCM allows `onMessageReceived` about
 * 20 seconds.
 */
object PushMessages {
  private const val TAG = "SessionPush"

  /**
   * The conversation on screen while the app is in front, which gets no notification: the app says
   * so (`setOpenConversation`). Null whenever the app is not in front, including in a process the
   * push started.
   */
  @Volatile var openConversation: String? = null

  /** Whether the app is in front, and whether a notification then makes its sound. */
  @Volatile var inFront = false
  @Volatile var soundWhenOpen = true

  /**
   * The one network a push comes from: the push server watches the swarms of the network its oxend
   * is on, mainnet, and the app subscribes nowhere else.
   */
  private const val NETWORK = "mainnet"

  fun received(context: Context, data: Map<String, String>) {
    val enc = data["enc_payload"]
    if (enc == null) {
      Log.w(TAG, "push without enc_payload: ${data.keys.sorted().joinToString()}")
      return
    }
    val db = database(context)
    val outcome =
        PushNative.handle(
            enc,
            db.path,
            db.key,
            db.netid,
            PushStrings.get(context, "you"),
            openConversation,
        )
    Log.i(TAG, "push ${outcome.why}")
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    remove(manager, outcome.stale.toList(), context)
    if (outcome.kind != null && outcome.id != null) post(context, manager, outcome)
  }

  /** Where the database is, under which network, and the key it opens with, when it can be read. */
  internal class Database(val path: String, val netid: String, val key: String?)

  internal fun database(context: Context): Database {
    // libsession's root, as modules/storage-roots makes it: a directory per network.
    val root = File(context.filesDir, "session")
    val netid = NETWORK
    val key =
        try {
          DatabaseKeyStore.read(context)
        } catch (e: DatabaseKeyStore.Unavailable) {
          Log.w(TAG, "database key unavailable: ${e.message}")
          null
        }
    return Database(File(root, "$netid/session.db").path, netid, key)
  }

  /**
   * Posts and removals the app asks for, in the order it asks and off its JavaScript thread: each
   * is a binder call or several, and a burst of a hundred would stall the screen.
   */
  private val fromApp = Executors.newSingleThreadExecutor()

  /**
   * Notifications waiting for [fromApp], posted together: a burst updates each conversation's
   * notification once, where one update a message would run into Android's limit on how often an
   * app may post, past which it drops updates.
   */
  private val waiting = ArrayList<Map<String, Any?>>()

  fun postIncomingLater(context: Context, notification: Map<String, Any?>) {
    synchronized(waiting) {
      waiting.add(notification)
      // Already queued to be posted with the rest.
      if (waiting.size > 1) return
    }
    fromApp.execute {
      val taken = synchronized(waiting) { ArrayList(waiting).also { waiting.clear() } }
      val manager = context.getSystemService(NotificationManager::class.java)
      if (manager != null) postAll(context, manager, taken.mapNotNull { incoming(it) })
    }
  }

  fun removeLater(context: Context, ids: List<String>) {
    fromApp.execute { remove(context, ids) }
  }

  /**
   * A notification for a message that arrived while the app runs, as the bridge decided it
   * (`IncomingNotification`): posted as a push's would be, so the two look the same and a later
   * removal finds either by its id.
   */
  private fun incoming(notification: Map<String, Any?>): PushOutcome? {
    val id = notification["id"] as? String ?: return null
    val request = notification["kind"] == "request"
    return PushOutcome(
            why = "arrived while open",
            kind = if (request) "message_request" else "message",
            id = id,
            thread = if (request) REQUESTS_THREAD else notification["conversationId"] as? String,
            sender = notification["sender"] as? String,
            body = notification["body"] as? String,
            attachment = notification["attachment"] as? String,
            attachments = (notification["attachments"] as? Number)?.toInt() ?: 0,
            timestampMs = (notification["timestamp"] as? Number)?.toLong() ?: 0,
            messageId = (notification["messageId"] as? Number)?.toLong() ?: -1,
        badge = -1,
        stale = emptyArray(),
    )
  }

  /**
   * Replaces a conversation's notification whose reply did not go with one saying so, so the reply
   * box stops waiting. It keeps the messages it showed, so that reading one still takes it down,
   * and tapping it opens the conversation as before.
   */
  fun replyFailed(context: Context, manager: NotificationManager, conversation: String) {
    Channel.MESSAGES.ensure(context)
    synchronized(shownLock) {
      val shown = shownIn(manager, conversation)
      val notification =
          builder(
                  context,
                  Channel.MESSAGES,
                  PushStrings.get(context, "appName"),
                  PushStrings.get(context, "replyFailed"),
              )
              .setWhen(System.currentTimeMillis())
              .addExtras(extras(conversation, "message", shown))
              .setContentIntent(openIntent(context, "message", conversation, shown.firstOrNull()))
              .build()
      manager.notify(conversation, 0, notification)
    }
  }

  /**
   * Takes down a notification just replied to from. Android 15 keeps one alive after a direct
   * reply and ignores a cancel until the app has updated it, so it is updated, silently, first; and
   * the cancel waits a moment, as the system applies both in its own time and a cancel that
   * overtakes the update is ignored. Blocks for that moment: call it off the main thread.
   */
  fun dismissAfterReply(context: Context, manager: NotificationManager, id: String) {
    Channel.MESSAGES.ensure(context)
    val update =
        builder(context, Channel.MESSAGES, PushStrings.get(context, "appName"), "")
            .setOnlyAlertOnce(true)
            .build()
    manager.notify(id, 0, update)
    Thread.sleep(UPDATE_SETTLE_MS)
    manager.cancel(id, 0)
  }

  private const val UPDATE_SETTLE_MS = 750L

  /**
   * Takes down notifications by id, posted here or by a push: a message is taken out of its
   * conversation's notification, which goes when nothing is left in it.
   */
  fun remove(context: Context, ids: List<String>) {
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    remove(manager, ids, context)
  }

  private fun remove(manager: NotificationManager, ids: List<String>, context: Context) {
    if (ids.isEmpty()) return
    val gone = ids.toSet()
    synchronized(shownLock) {
      for (posted in manager.activeNotifications) {
        val tag = posted.tag ?: continue
        if (tag in gone) {
          manager.cancel(tag, 0)
          continue
        }
        val extras = posted.notification.extras
        val shown = shownOf(extras)
        val left = shown.filter { it.id !in gone }
        if (left.size == shown.size) continue
        if (left.isEmpty()) {
          manager.cancel(tag, 0)
        } else {
          val kind = extras.getString(EXTRA_KIND) ?: "message"
          postShown(context, manager, tag, kind, left, alert = false)
        }
      }
    }
  }

  /**
   * Takes the messages up to and including [through] out of [conversation]'s notification, as a
   * reply answers them, and returns whether any newer one is left showing.
   */
  fun answered(
      context: Context,
      manager: NotificationManager,
      conversation: String,
      through: String,
  ): Boolean {
    synchronized(shownLock) {
      val shown = shownIn(manager, conversation)
      val at = shown.indexOfFirst { it.id == through }
      val left = if (at < 0) shown else shown.drop(at + 1)
      if (left.isNotEmpty() && left.size < shown.size)
        postShown(context, manager, conversation, "message", left, alert = false)
      return left.isNotEmpty()
    }
  }

  /** Whether [conversation]'s notification shows a message newer than [than]. */
  fun showsNewer(manager: NotificationManager, conversation: String, than: String): Boolean {
    val shown = shownIn(manager, conversation)
    val at = shown.indexOfFirst { it.id == than }
    return at >= 0 && at < shown.size - 1
  }

  /** The thread libsession groups every message request under (`REQUESTS_THREAD`). */
  private const val REQUESTS_THREAD = "message-requests"

  /**
   * Held while a notification is read and posted again: a push, an action and the app can each be
   * adding to or taking from the same one at once.
   */
  private val shownLock = Any()

  /**
   * One per conversation, as legacy Android's are, holding its unread messages. One per message
   * would also run into Android's limit of 50 notifications an app, past which it drops a post
   * without a word, and a catch-up after being offline is well past that.
   */
  private fun post(context: Context, manager: NotificationManager, outcome: PushOutcome) =
      postAll(context, manager, listOf(outcome))

  /** Adds each to its conversation's notification, posting each notification once. */
  private fun postAll(context: Context, manager: NotificationManager, outcomes: List<PushOutcome>) {
    val appName = PushStrings.get(context, "appName")
    val byTag = LinkedHashMap<String, Pair<String, MutableList<Shown>>>()
    for (outcome in outcomes) {
      val kind = outcome.kind ?: continue
      val id = outcome.id ?: continue
      val message =
          Shown(
              id = id,
              sender = if (kind == "message") outcome.sender ?: appName else appName,
              body =
                  when (kind) {
                    "message" -> outcome.body ?: placeholder(context, outcome)
                    "message_request" -> PushStrings.get(context, "request")
                    else -> PushStrings.get(context, "generic")
                  },
              whenMs = outcome.timestampMs.takeIf { it > 0 } ?: System.currentTimeMillis(),
              messageId = outcome.messageId,
          )
      byTag.getOrPut(outcome.thread ?: id) { kind to mutableListOf() }.second.add(message)
    }
    synchronized(shownLock) {
      for ((tag, added) in byTag) {
        val (kind, messages) = added
        val ids = messages.map { it.id }.toSet()
        val shown =
            (shownIn(manager, tag).filter { it.id !in ids } + messages)
                .sortedBy { it.whenMs }
                .takeLast(MAX_SHOWN)
        postShown(context, manager, tag, kind, shown, alert = true)
      }
    }
  }

  /** As many messages as a notification shows, newest last: legacy Android's limit. */
  private const val MAX_SHOWN = 8

  /** The messages a notification shows, kept in its extras so that any process can change it. */
  private const val EXTRA_MESSAGES = "session_messages"
  private const val EXTRA_KIND = "session_kind"

  private class Shown(
      val id: String,
      val sender: String,
      val body: String,
      val whenMs: Long,
      val messageId: Long,
  ) {
    fun bundle() =
        Bundle().apply {
          putString("id", id)
          putString("sender", sender)
          putString("body", body)
          putLong("when", whenMs)
          putLong("messageId", messageId)
        }

    companion object {
      fun of(bundle: Bundle): Shown? {
        return Shown(
            id = bundle.getString("id") ?: return null,
            sender = bundle.getString("sender") ?: return null,
            body = bundle.getString("body") ?: return null,
            whenMs = bundle.getLong("when"),
            messageId = bundle.getLong("messageId", -1),
        )
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun shownOf(extras: Bundle): List<Shown> =
      extras.getParcelableArrayList<Bundle>(EXTRA_MESSAGES)?.mapNotNull { Shown.of(it) }
          ?: emptyList()

  private fun shownIn(manager: NotificationManager, tag: String): List<Shown> =
      manager.activeNotifications
          .firstOrNull { it.tag == tag && it.id == 0 }
          ?.let { shownOf(it.notification.extras) } ?: emptyList()

  private fun extras(conversation: String, kind: String, shown: List<Shown>) =
      Bundle().apply {
        putString(EXTRA_CONVERSATION, conversation)
        putString(EXTRA_KIND, kind)
        putParcelableArrayList(EXTRA_MESSAGES, ArrayList(shown.map { it.bundle() }))
      }

  /**
   * Posts [tag]'s notification showing [shown]: making its sound for a message just added, and
   * silently when one was only taken out. Under [shownLock].
   */
  private fun postShown(
      context: Context,
      manager: NotificationManager,
      tag: String,
      kind: String,
      shown: List<Shown>,
      alert: Boolean,
  ) {
    val channel = if (kind == "message_request") Channel.REQUESTS else Channel.MESSAGES
    channel.ensure(context)
    val latest = shown.last()
    val built =
        builder(context, channel, latest.sender, latest.body)
            .setWhen(latest.whenMs)
            .setOnlyAlertOnce(!alert)
            .addExtras(extras(tag, kind, shown))
            // Opens where reading starts: the oldest message it shows.
            .setContentIntent(openIntent(context, kind, tag, shown.first()))
    // A message's notification can be read or answered where it is, as legacy Android's can; a
    // request's opens the requests, where it is approved first.
    if (kind == "message") {
      built.setStyle(messagingStyle(context, shown))
      NotificationActions.add(context, built, tag, latest.id)
    }
    manager.notify(tag, 0, built.build())
  }

  private fun messagingStyle(context: Context, shown: List<Shown>): Notification.Style {
    val you = PushStrings.get(context, "you")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val style = Notification.MessagingStyle(Person.Builder().setName(you).build())
      for (m in shown)
        style.addMessage(
            Notification.MessagingStyle.Message(
                m.body,
                m.whenMs,
                Person.Builder().setName(m.sender).build(),
            )
        )
      return style
    }
    @Suppress("DEPRECATION") val style = Notification.MessagingStyle(you)
    @Suppress("DEPRECATION") for (m in shown) style.addMessage(m.body, m.whenMs, m.sender)
    return style
  }

  /**
   * A sample of what a message notification shows with the current settings, for the Notifications
   * page. Replaces the previous one; tapping it opens the app.
   */
  fun preview(context: Context, title: String, body: String) {
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    Channel.MESSAGES.ensure(context)
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val notification =
        builder(context, Channel.MESSAGES, title, body)
            .setWhen(System.currentTimeMillis())
            .setContentIntent(
                launch?.let {
                  PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
                }
            )
            .build()
    manager.notify(PREVIEW_TAG, 0, notification)
  }

  private const val PREVIEW_TAG = "preview"

  /**
   * The extra a notification's conversation is kept under: its group is not it while the app is
   * in front, when it goes in the silent group.
   */
  const val EXTRA_CONVERSATION = "session_conversation"

  /** The group a notification silenced while the app is in front goes in, when it has none. */
  private const val SILENT_GROUP = "silent"

  private fun builder(
      context: Context,
      channel: Channel,
      title: String,
      body: String,
  ): Notification.Builder {
    val builder =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          Notification.Builder(context, channel.id)
        } else {
          @Suppress("DEPRECATION") Notification.Builder(context)
        }
    // Silenced as the support library's setSilent does it: in a group, a notification that alerts
    // only for the summary makes no sound itself, and these have no summary.
    if (inFront && !soundWhenOpen && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      builder.setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY)
      builder.setGroup(SILENT_GROUP)
    }
    return builder
        // Drawn by its alpha alone, so a full-colour launcher icon would be a white square.
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(Notification.BigTextStyle().bigText(body))
        .setShowWhen(true)
        .setAutoCancel(true)
        .setCategory(Notification.CATEGORY_MESSAGE)
  }

  /** What a message with no text says instead: its first attachment's kind. */
  private fun placeholder(context: Context, outcome: PushOutcome): String =
      when {
        outcome.attachments > 1 -> PushStrings.get(context, "attachments")
        outcome.attachment != null -> PushStrings.get(context, outcome.attachment)
        else -> PushStrings.get(context, "generic")
      }

  /** Opens the conversation a message notification belongs to, or the app for any other. */
  private fun openIntent(
      context: Context,
      kind: String,
      tag: String,
      opensOn: Shown?,
  ): PendingIntent? {
    val launch =
        context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    if (kind == "message") {
      // The app's own scheme and its conversation route (`routes.conversation`), open on the
      // message (`LAND_ON_PARAM`).
      val messageId = opensOn?.messageId ?: -1
      val at = if (messageId >= 0) "?at=$messageId" else ""
      launch.action = Intent.ACTION_VIEW
      launch.data = Uri.parse("session:///c/${Uri.encode(tag)}$at")
    } else if (kind == "message_request") {
      // The requests list (`routes.requests`): a request is opened from there.
      launch.action = Intent.ACTION_VIEW
      launch.data = Uri.parse("session:///requests")
    }
    launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    return PendingIntent.getActivity(
        context,
        tag.hashCode(),
        launch,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }
}
