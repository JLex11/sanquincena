package com.margelo.nitro.app.quickaddoverlay

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import org.json.JSONArray
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/**
 * Queues launcher-shortcut taps (sanquincena://shortcut/<id>) for the main
 * app's JS runtime. Same contract as the other bridges: MainActivity hands
 * the intent over, the id lands in a JSONL queue under filesDir/shortcuts/,
 * and JS drains it on startup/resume so a cold start works.
 */
object ShortcutBridge {
  private const val TAG = "QuickAddOverlay"
  private const val DIRECTORY_NAME = "shortcuts"
  private const val PENDING_FILE_NAME = "pending.jsonl"
  private const val MAX_QUEUED = 10
  const val SCHEME = "sanquincena"
  const val HOST = "shortcut"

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
    val data = intent.data ?: return
    if (!SCHEME.equals(data.scheme, ignoreCase = true)) return
    if (!HOST.equals(data.host, ignoreCase = true)) return
    val id = data.pathSegments.firstOrNull()?.trim().orEmpty()
    // Consume the deep link so Activity recreation cannot replay the tap.
    intent.data = null
    if (id.isEmpty()) return

    val appContext = context.applicationContext
    executor.execute {
      synchronized(lock) { appendId(appContext, id) }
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

  fun takePending(context: Context): String {
    val appContext = context.applicationContext
    return synchronized(lock) {
      val lines = mutableListOf<String>()
      // Recover leftovers from a crash mid-drain before touching the live queue.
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
        val id = line.trim()
        if (id.isNotEmpty()) array.put(id)
      }
      array.toString()
    }
  }

  private fun notifyCallbacks() {
    main.post {
      for (callback in callbacks) callback.callOnUI()
    }
  }

  private fun appendId(context: Context, id: String) {
    val file = pendingFile(context)
    val directory = file.parentFile
    if (directory == null || (!directory.isDirectory && !directory.mkdirs())) {
      Log.w(TAG, "No se pudo preparar el directorio de shortcuts.")
      return
    }
    val existing =
      if (file.isFile) {
        runCatching { file.readLines(Charsets.UTF_8) }.getOrElse { emptyList() }
      } else {
        emptyList()
      }.filter { it.isNotBlank() }
    val lines = (existing + id).takeLast(MAX_QUEUED)
    val temporary = File(directory, "${file.name}.tmp")
    try {
      temporary.writeText(lines.joinToString(separator = "\n"), Charsets.UTF_8)
      if (!temporary.renameTo(file)) {
        file.delete()
        if (!temporary.renameTo(file)) {
          Log.w(TAG, "No se pudo publicar la cola de shortcuts.")
          return
        }
      }
    } catch (error: Throwable) {
      Log.w(TAG, "No se pudo escribir la cola de shortcuts.", error)
    } finally {
      if (temporary.exists()) temporary.delete()
    }
  }

  private fun pendingFile(context: Context): File =
    File(File(context.filesDir, DIRECTORY_NAME), PENDING_FILE_NAME)
}