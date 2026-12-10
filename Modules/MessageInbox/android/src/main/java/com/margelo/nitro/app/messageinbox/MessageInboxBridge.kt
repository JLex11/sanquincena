package com.margelo.nitro.app.messageinbox

import android.content.Context
import android.content.SharedPreferences
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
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

  // In-memory mirrors of the SharedPreferences settings. The notification
  // listener runs for every notification on the device, so re-reading and
  // re-parsing preferences per notification is wasted work; the setters
  // below refresh the caches whenever JS writes new settings.
  @Volatile private var cachedCaptureEnabled: Boolean? = null
  @Volatile private var cachedSmsCaptureEnabled: Boolean? = null
  @Volatile private var cachedAllowedPackages: Set<String>? = null

  // Scan state for the pending queue file, guarded by lock. -1 means the file
  // has not been read in this process yet; the first append scans it once so
  // the direct-append fast path knows its size, keys and staleness.
  private var pendingEntryCount = -1
  private var pendingNeedsCompaction = false
  // Oldest receivedAtMillis in the pending file, guarded by lock (null when
  // the queue is empty or unscanned). The direct-append fast path compares
  // against this so an entry that ages past MAX_PENDING_AGE_MILLIS while the
  // process stays alive still forces a compaction rewrite on the next append.
  private var oldestPendingReceivedAtMillis: Long? = null
  private val pendingDedupeKeys = mutableSetOf<String>()

  // Volatile mirror of seenIds.isNotEmpty() so the no-file fast path in
  // takeCapturedMessages can stay lock-free in the common case while still
  // clearing seen ids exactly like the old unconditional drain did.
  @Volatile private var hasSeenIds = false

  private fun preferences(context: Context): SharedPreferences =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun isCaptureEnabled(context: Context): Boolean {
    cachedCaptureEnabled?.let { return it }
    // Double-checked under lock: publishing the lazily read value outside
    // the lock could overwrite a newer value a JS setter just published.
    synchronized(lock) {
      cachedCaptureEnabled?.let { return it }
      val value = preferences(context).getBoolean(KEY_CAPTURE_ENABLED, false)
      cachedCaptureEnabled = value
      return value
    }
  }

  fun setCaptureEnabled(context: Context, enabled: Boolean) {
    synchronized(lock) {
      cachedCaptureEnabled = enabled
      preferences(context).edit().putBoolean(KEY_CAPTURE_ENABLED, enabled).apply()
    }
  }

  fun allowedPackages(context: Context): List<String> = allowedPackagesSet(context).toList()

  private fun allowedPackagesSet(context: Context): Set<String> {
    cachedAllowedPackages?.let { return it }
    synchronized(lock) {
      cachedAllowedPackages?.let { return it }
      val raw = preferences(context).getString(KEY_ALLOWED_PACKAGES, "[]") ?: "[]"
      val parsed = LinkedHashSet(parsePackages(raw))
      cachedAllowedPackages = parsed
      return parsed
    }
  }

  fun isPackageAllowed(context: Context, packageName: String): Boolean =
    packageName.isNotBlank() && allowedPackagesSet(context).contains(packageName)

  fun isSmsCaptureEnabled(context: Context): Boolean {
    cachedSmsCaptureEnabled?.let { return it }
    synchronized(lock) {
      cachedSmsCaptureEnabled?.let { return it }
      val value = preferences(context).getBoolean(KEY_SMS_CAPTURE_ENABLED, false)
      cachedSmsCaptureEnabled = value
      return value
    }
  }

  fun setSmsCaptureEnabled(context: Context, enabled: Boolean) {
    synchronized(lock) {
      cachedSmsCaptureEnabled = enabled
      preferences(context).edit().putBoolean(KEY_SMS_CAPTURE_ENABLED, enabled).apply()
    }
  }

  fun wasSmsPermissionAsked(context: Context): Boolean =
    preferences(context).getBoolean(KEY_SMS_PERMISSION_ASKED, false)

  fun markSmsPermissionAsked(context: Context) {
    preferences(context).edit().putBoolean(KEY_SMS_PERMISSION_ASKED, true).apply()
  }

  fun setAllowedPackagesJson(context: Context, packagesJson: String) {
    val parsed = parsePackages(packagesJson)
    val canonical = JSONArray(parsed).toString()
    synchronized(lock) {
      preferences(context).edit().putString(KEY_ALLOWED_PACKAGES, canonical).apply()
      cachedAllowedPackages = LinkedHashSet(parsed)
    }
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
      ensureQueueScannedLocked(file, cutoff)
      val dedupeKey = message.dedupeKey?.takeIf { it.isNotEmpty() }
      if (dedupeKey != null && pendingDedupeKeys.contains(dedupeKey)) return false
      // Fast path: append one line instead of reading and rewriting the whole
      // queue. The rewrite below still runs when the queue was scanned with
      // stale entries or has grown past the retention cap.
      val now = System.currentTimeMillis()
      val oldestIsStale =
        oldestPendingReceivedAtMillis?.let { now - it > MAX_PENDING_AGE_MILLIS } ?: false
      if (!pendingNeedsCompaction && !oldestIsStale && pendingEntryCount + 1 <= MAX_PENDING_MESSAGES) {
        if (appendDirectLocked(file, message)) {
          pendingEntryCount += 1
          dedupeKey?.let { pendingDedupeKeys.add(it) }
          val oldest = oldestPendingReceivedAtMillis
          oldestPendingReceivedAtMillis =
            if (oldest == null || message.receivedAtMillis < oldest) message.receivedAtMillis
            else oldest
          return true
        }
      }
      val entries = readEntries(file)
      if (entries.any { it.dedupeKeyValue() == dedupeKey && dedupeKey != null }) return false
      val retained =
        entries.filter { entry -> entry.optLong("receivedAtMillis", 0L) >= cutoff }.toMutableList()
      retained.add(message.toQueueJson())
      val trimmed =
        if (retained.size > MAX_PENDING_MESSAGES) {
          retained.subList(retained.size - MAX_PENDING_MESSAGES, retained.size).toList()
        } else {
          retained
        }
      val written = writeEntries(file, trimmed)
      if (!written) resetQueueStateLocked()
      if (written) {
        pendingEntryCount = trimmed.size
        pendingNeedsCompaction = false
        pendingDedupeKeys.clear()
        oldestPendingReceivedAtMillis =
          trimmed.minOfOrNull { entry -> entry.optLong("receivedAtMillis", 0L) }
        for (entry in trimmed) entry.dedupeKeyValue()?.let { pendingDedupeKeys.add(it) }
      }
      return written
    }
  }

  /** Drains the queue and returns the contract JSON array consumed by JS. */
  fun takeCapturedMessages(context: Context): String {
    val file = pendingFile(context)
    // JS drains the queue on every resume; with nothing captured that must
    // not contend on lock in the common case.
    if (!file.exists() && !hasSeenIds) return "[]"
    synchronized(lock) {
      if (!file.exists()) {
        seenIds.clear()
        hasSeenIds = false
        resetQueueStateLocked()
        return "[]"
      }
      val cutoff = System.currentTimeMillis() - MAX_PENDING_AGE_MILLIS
      val messages = JSONArray()
      for (entry in readEntries(file)) {
        if (entry.optLong("receivedAtMillis", 0L) < cutoff) continue
        messages.put(entry.toOutputJson())
      }
      runCatching { file.delete() }
      seenIds.clear()
      hasSeenIds = false
      resetQueueStateLocked()
      return messages.toString()
    }
  }

  fun clearCapturedMessages(context: Context) {
    synchronized(lock) {
      runCatching { pendingFile(context).delete() }
      seenIds.clear()
      hasSeenIds = false
      resetQueueStateLocked()
    }
  }

  private fun markSeen(dedupeKey: String): Boolean {
    val added = seenIds.add(dedupeKey)
    if (added) hasSeenIds = true
    if (seenIds.size > MAX_SEEN_IDS) {
      val iterator = seenIds.iterator()
      if (iterator.hasNext()) {
        iterator.next()
        iterator.remove()
      }
    }
    return added
  }

  private fun ensureQueueScannedLocked(file: File, cutoff: Long) {
    if (pendingEntryCount >= 0) return
    val entries = readEntries(file)
    pendingDedupeKeys.clear()
    for (entry in entries) entry.dedupeKeyValue()?.let { pendingDedupeKeys.add(it) }
    pendingEntryCount = entries.size
    oldestPendingReceivedAtMillis =
      entries.minOfOrNull { entry -> entry.optLong("receivedAtMillis", 0L) }
    pendingNeedsCompaction =
      entries.any { it.optLong("receivedAtMillis", 0L) < cutoff }
  }

  private fun appendDirectLocked(file: File, message: CapturedMessage): Boolean {
    val directory = file.parentFile ?: return false
    if (!directory.isDirectory && !directory.mkdirs()) return false
    return runCatching {
      FileOutputStream(file, true).use { out ->
        out.write((message.toQueueJson().toString() + "\n").toByteArray(Charsets.UTF_8))
      }
      true
    }.getOrDefault(false)
  }

  private fun resetQueueStateLocked() {
    pendingEntryCount = -1
    pendingNeedsCompaction = false
    oldestPendingReceivedAtMillis = null
    pendingDedupeKeys.clear()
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

private fun JSONObject.dedupeKeyValue(): String? =
  if (isNull("dedupeKey")) null else optString("dedupeKey").takeIf { it.isNotEmpty() }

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
