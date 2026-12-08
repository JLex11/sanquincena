package com.margelo.nitro.app.messageinbox

import android.content.Context
import android.content.SharedPreferences
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.util.concurrent.CopyOnWriteArraySet

/**
 * State shared by the JS hybrid object and [SanQuincenaNotificationListener].
 *
 * The listener runs in the main process but must keep capturing while no JS runtime
 * exists, so everything it needs lives in SharedPreferences and in an append-only
 * JSONL queue under `filesDir/message-inbox/pending.jsonl`.
 */
object MessageInboxBridge {
  private const val PREFS_NAME = "sanquincena.message.inbox"
  private const val KEY_CAPTURE_ENABLED = "captureEnabled"
  private const val KEY_ALLOWED_PACKAGES = "allowedPackagesJson"
  private const val KEY_SMS_CAPTURE_ENABLED = "smsCaptureEnabled"
  private const val KEY_SMS_PERMISSION_ASKED = "smsPermissionAsked"
  private const val DIRECTORY_NAME = "message-inbox"
  private const val PENDING_FILE_NAME = "pending.jsonl"

  /** Oldest and largest queue the app keeps; both are enforced on every write. */
  const val MAX_PENDING_MESSAGES = 200
  const val MAX_PENDING_AGE_MILLIS = 7L * 24L * 60L * 60L * 1000L

  private const val MAX_SEEN_IDS = 500

  private val captureCallbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()
  private val lock = Any()
  private val seenIds = LinkedHashSet<String>()

  private fun preferences(context: Context): SharedPreferences =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun isCaptureEnabled(context: Context): Boolean =
    preferences(context).getBoolean(KEY_CAPTURE_ENABLED, false)

  fun setCaptureEnabled(context: Context, enabled: Boolean) {
    preferences(context).edit().putBoolean(KEY_CAPTURE_ENABLED, enabled).apply()
  }

  fun allowedPackages(context: Context): List<String> {
    val raw = preferences(context).getString(KEY_ALLOWED_PACKAGES, "[]") ?: "[]"
    return parsePackages(raw)
  }

  fun isPackageAllowed(context: Context, packageName: String): Boolean =
    packageName.isNotBlank() && allowedPackages(context).contains(packageName)

  fun isSmsCaptureEnabled(context: Context): Boolean =
    preferences(context).getBoolean(KEY_SMS_CAPTURE_ENABLED, false)

  fun setSmsCaptureEnabled(context: Context, enabled: Boolean) {
    preferences(context).edit().putBoolean(KEY_SMS_CAPTURE_ENABLED, enabled).apply()
  }

  fun wasSmsPermissionAsked(context: Context): Boolean =
    preferences(context).getBoolean(KEY_SMS_PERMISSION_ASKED, false)

  fun markSmsPermissionAsked(context: Context) {
    preferences(context).edit().putBoolean(KEY_SMS_PERMISSION_ASKED, true).apply()
  }

  fun setAllowedPackagesJson(context: Context, packagesJson: String) {
    val canonical = JSONArray(parsePackages(packagesJson)).toString()
    preferences(context).edit().putString(KEY_ALLOWED_PACKAGES, canonical).apply()
  }

  fun addCaptureCallback(callback: Callback<() -> Unit>) {
    captureCallbacks.add(callback)
  }

  fun clearCaptureCallbacks() {
    captureCallbacks.clear()
  }

  /** Tells the live JS runtime that the queue grew (the service shares this object). */
  fun notifyMessagesCaptured() {
    for (callback in captureCallbacks) callback.callOnUI()
  }

  /**
   * Appends one captured notification unless it is older than the retention window
   * or was already seen (same status bar key, text hash and post time).
   */
  fun append(context: Context, message: CapturedMessage): Boolean {
    synchronized(lock) {
      if (!message.dedupeKey.isNullOrBlank() && !markSeen(message.dedupeKey)) return false
      val file = pendingFile(context)
      val cutoff = System.currentTimeMillis() - MAX_PENDING_AGE_MILLIS
      val entries = readEntries(file)
      if (entries.any { it.optString("dedupeKey") == message.dedupeKey }) return false
      val retained =
        entries.filter { entry -> entry.optLong("receivedAtMillis", 0L) >= cutoff }.toMutableList()
      retained.add(message.toQueueJson())
      val trimmed =
        if (retained.size > MAX_PENDING_MESSAGES) {
          retained.subList(retained.size - MAX_PENDING_MESSAGES, retained.size).toList()
        } else {
          retained
        }
      return writeEntries(file, trimmed)
    }
  }

  /** Drains the queue and returns the contract JSON array consumed by JS. */
  fun takeCapturedMessages(context: Context): String {
    synchronized(lock) {
      val file = pendingFile(context)
      val cutoff = System.currentTimeMillis() - MAX_PENDING_AGE_MILLIS
      val messages = JSONArray()
      for (entry in readEntries(file)) {
        if (entry.optLong("receivedAtMillis", 0L) < cutoff) continue
        messages.put(entry.toOutputJson())
      }
      runCatching { file.delete() }
      seenIds.clear()
      return messages.toString()
    }
  }

  fun clearCapturedMessages(context: Context) {
    synchronized(lock) {
      runCatching { pendingFile(context).delete() }
      seenIds.clear()
    }
  }

  private fun markSeen(dedupeKey: String): Boolean {
    val added = seenIds.add(dedupeKey)
    if (seenIds.size > MAX_SEEN_IDS) {
      val iterator = seenIds.iterator()
      if (iterator.hasNext()) {
        iterator.next()
        iterator.remove()
      }
    }
    return added
  }

  private fun pendingFile(context: Context): File =
    File(File(context.filesDir, DIRECTORY_NAME), PENDING_FILE_NAME)

  private fun parsePackages(raw: String): List<String> {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return emptyList()
    return try {
      val array = JSONArray(trimmed)
      val packages = LinkedHashSet<String>()
      for (index in 0 until array.length()) {
        val value = array.optString(index, "").trim()
        if (value.isNotEmpty()) packages.add(value)
      }
      packages.toList()
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun readEntries(file: File): List<JSONObject> {
    if (!file.isFile) return emptyList()
    return runCatching {
      file.readLines(Charsets.UTF_8).mapNotNull { line ->
        line.trim().takeIf { it.isNotEmpty() }?.let { text ->
          runCatching { JSONObject(text) }.getOrNull()
        }
      }
    }.getOrElse { emptyList() }
  }

  private fun writeEntries(file: File, entries: List<JSONObject>): Boolean {
    val directory = file.parentFile ?: return false
    if (!directory.isDirectory && !directory.mkdirs()) return false
    val content =
      buildString {
        for (entry in entries) {
          append(entry.toString())
          append('\n')
        }
      }
    return runCatching {
      val temporary = File(directory, "${file.name}.tmp")
      temporary.writeText(content, Charsets.UTF_8)
      if (!temporary.renameTo(file)) {
        file.delete()
        if (!temporary.renameTo(file)) {
          file.writeText(content, Charsets.UTF_8)
          temporary.delete()
        }
      }
      true
    }.getOrElse { false }
  }
}

/** One captured notification shaped like the JS `MessageEnvelope` contract. */
data class CapturedMessage(
  val id: String,
  val dedupeKey: String?,
  val issuerHint: String?,
  val title: String?,
  val body: String,
  val receivedAtMillis: Long,
) {
  fun toQueueJson(): JSONObject =
    JSONObject()
      .put("id", id)
      .put("source", "notification")
      .put("dedupeKey", dedupeKey ?: JSONObject.NULL)
      .put("issuerHint", issuerHint ?: JSONObject.NULL)
      .put("title", title ?: JSONObject.NULL)
      .put("body", body)
      .put("receivedAtMillis", receivedAtMillis)
}

/** Converts one queue line into the frozen `MessageEnvelope`-shaped contract. */
private fun JSONObject.toOutputJson(): JSONObject {
  val output =
    JSONObject()
      .put("id", optString("id"))
      .put("source", "notification")
      .put("body", optString("body"))
      .put(
        "receivedAtISO",
        Instant.ofEpochMilli(optLong("receivedAtMillis", 0L)).toString(),
      )
  if (!isNull("issuerHint")) {
    optString("issuerHint").takeIf { it.isNotEmpty() }?.let { output.put("issuerHint", it) }
  }
  if (!isNull("title")) {
    optString("title").takeIf { it.isNotEmpty() }?.let { output.put("title", it) }
  }
  return output
}
