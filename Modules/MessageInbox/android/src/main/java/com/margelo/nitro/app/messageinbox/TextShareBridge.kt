package com.margelo.nitro.app.messageinbox

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/**
 * Receives plain text shared through the Android share sheet (for example a
 * bank message copied out of Nequi) and queues it for the JS inbox. Same
 * contract as ReceiptShareBridge: the Activity hands the intent over, the
 * text lands in an atomic JSONL queue under filesDir/text-share/, and JS
 * drains it on startup/resume so a share survives process death.
 *
 * This queue is deliberately separate from the captured-notifications queue:
 * shared text must not require notification-listener or SMS permission.
 */
object TextShareBridge {
  private const val TAG = "MessageInbox"
  private const val DIRECTORY_NAME = "text-share"
  private const val PENDING_FILE_NAME = "pending.jsonl"
  private const val MAX_ENTRY_CHARS = 10_000
  private const val MAX_QUEUED = 10

  private val executor = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private val callbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()
  private val lock = Any()

  fun addCallback(callback: Callback<() -> Unit>) {
    callbacks.add(callback)
  }

  fun clearCallbacks() {
    callbacks.clear()
  }

  fun handleIntent(context: Context, intent: Intent?) {
    if (intent == null) return
    val action = intent.action
    if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return

    val texts =
      try {
        collectTexts(intent)
      } catch (error: Throwable) {
        Log.w(TAG, "No se pudo leer el texto compartido.", error)
        emptyList()
      }
    // Only consume the intent when this bridge actually took text. Image
    // shares arrive through the same SEND actions: ReceiptShareBridge runs
    // after this one and needs the action, EXTRA_STREAM and clip URIs intact.
    if (texts.isEmpty()) return
    consumeIntent(intent)

    val appContext = context.applicationContext
    executor.execute {
      synchronized(lock) { appendTexts(appContext, texts) }
      notifyCallbacks()
    }
  }

  fun notifyIfPending(context: Context) {
    val appContext = context.applicationContext
    executor.execute {
      if (!pendingFile(appContext).isFile) return@execute
      notifyCallbacks()
    }
  }

  fun takeSharedTexts(context: Context): String {
    val appContext = context.applicationContext
    return synchronized(lock) {
      val lines = mutableListOf<String>()
      // Recover leftovers from a crash mid-drain before touching the live
      // queue (draining files are renamed, never deleted unread).
      val directory = pendingFile(appContext).parentFile
      directory
        ?.listFiles { file -> file.name.startsWith("draining-") }
        ?.sortedBy { it.name }
        ?.forEach { leftover ->
          lines += runCatching { leftover.readLines(Charsets.UTF_8) }.getOrElse { emptyList() }
          runCatching { leftover.delete() }
        }
      val file = pendingFile(appContext)
      if (file.isFile) {
        val draining = File(directory, "draining-${System.currentTimeMillis()}.jsonl")
        if (file.renameTo(draining)) {
          lines += runCatching { draining.readLines(Charsets.UTF_8) }.getOrElse { emptyList() }
          runCatching { draining.delete() }
        } else {
          lines += runCatching { file.readLines(Charsets.UTF_8) }.getOrElse { emptyList() }
          runCatching { file.delete() }
        }
      }
      if (lines.isEmpty()) return@synchronized "[]"
      val array = JSONArray()
      for (line in lines) {
        val entry = runCatching { JSONObject(line) }.getOrNull() ?: continue
        val text = entry.optString("text")
        if (text.isBlank()) continue
        val sharedAtMillis = entry.optLong("sharedAtMillis", System.currentTimeMillis())
        array.put(
          JSONObject()
            .put("text", text)
            .put("sharedAtISO", Instant.ofEpochMilli(sharedAtMillis).toString())
        )
      }
      array.toString()
    }
  }

  private fun notifyCallbacks() {
    main.post {
      for (callback in callbacks) callback.callOnUI()
    }
  }

  private fun collectTexts(intent: Intent): List<String> {
    val texts = LinkedHashSet<String>()
    when (val raw = intent.extras?.get(Intent.EXTRA_TEXT)) {
      is String -> texts.add(raw)
      is List<*> -> for (value in raw) if (value is String) texts.add(value)
    }
    if (texts.isEmpty()) {
      val clip = intent.clipData
      if (clip != null) {
        for (index in 0 until clip.itemCount) {
          clip.getItemAt(index).text?.toString()?.let { texts.add(it) }
        }
      }
    }
    return texts.mapNotNull { text ->
      val trimmed = text.trim()
      if (trimmed.isEmpty()) null else trimmed.take(MAX_ENTRY_CHARS)
    }
  }

  private fun consumeIntent(intent: Intent) {
    intent.removeExtra(Intent.EXTRA_TEXT)
    if (hasImageStream(intent)) return
    intent.action = null
    intent.clipData = null
  }

  private fun hasImageStream(intent: Intent): Boolean {
    when (val raw = intent.extras?.get(Intent.EXTRA_STREAM)) {
      is android.net.Uri -> return true
      is List<*> -> if (raw.any { it is android.net.Uri }) return true
    }
    val clip = intent.clipData ?: return false
    for (index in 0 until clip.itemCount) {
      if (clip.getItemAt(index).uri != null) return true
    }
    return false
  }

  private fun appendTexts(context: Context, texts: List<String>) {
    val file = pendingFile(context)
    val directory = file.parentFile
    if (directory == null || (!directory.isDirectory && !directory.mkdirs())) {
      Log.w(TAG, "No se pudo preparar el directorio de textos compartidos.")
      return
    }
    val existing =
      if (file.isFile) {
        runCatching { file.readLines(Charsets.UTF_8) }.getOrElse { emptyList() }
      } else {
        emptyList()
      }.filter { it.isNotBlank() }
    val now = System.currentTimeMillis()
    val lines = (existing + texts.map { JSONObject().put("text", it).put("sharedAtMillis", now).toString() })
      .takeLast(MAX_QUEUED)
    val temporary = File(directory, "${file.name}.tmp")
    try {
      temporary.writeText(lines.joinToString(separator = "\n"), Charsets.UTF_8)
      if (!temporary.renameTo(file)) {
        file.delete()
        if (!temporary.renameTo(file)) {
          Log.w(TAG, "No se pudo publicar la cola de textos compartidos.")
          return
        }
      }
    } catch (error: Throwable) {
      Log.w(TAG, "No se pudo escribir la cola de textos compartidos.", error)
    } finally {
      if (temporary.exists()) temporary.delete()
    }
  }

  private fun pendingFile(context: Context): File =
    File(File(context.filesDir, DIRECTORY_NAME), PENDING_FILE_NAME)
}