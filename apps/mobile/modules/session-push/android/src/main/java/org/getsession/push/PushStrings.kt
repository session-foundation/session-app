package org.getsession.push

import android.content.Context
import android.content.res.Resources

/**
 * The words a notification is made of, in the person's language.
 *
 * The app writes them from its catalogue at every launch (`setStrings`), so that a push handled
 * while it is not running still speaks the language it last spoke. Before the app has ever run,
 * they are the catalogue's for the device's language ([PushWordsGenerated]), then English.
 */
internal object PushStrings {
  private const val PREFS = "session.push.strings"

  val KEYS: Set<String> = PushWordsGenerated.ENGLISH.keys

  /** The device's language's words, by its catalogue code ([PushNative.catalogueCode]). */
  private val deviceWords: Map<String, String> by lazy {
    val locale = Resources.getSystem().configuration.locales[0]
    PushNative.catalogueCode(
            locale.language,
            locale.country,
            locale.script,
            PushWordsGenerated.BY_LOCALE.keys.toTypedArray(),
        )
        ?.let { PushWordsGenerated.BY_LOCALE[it]?.invoke() }
        .orEmpty()
  }

  fun save(context: Context, strings: Map<String, String>) {
    val editor = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
    for ((key, value) in strings) if (key in KEYS) editor.putString(key, value)
    editor.apply()
  }

  fun get(context: Context, key: String): String =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(key, null)
          ?: deviceWords[key]
          ?: PushWordsGenerated.ENGLISH.getValue(key)
}
