package com.margelo.nitro.app.messageinbox

import android.app.Notification
import android.content.pm.ApplicationInfo
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Captures bank notifications for the in-app inbox.
 *
 * It runs in the main process (no `android:process`), so it shares
 * [MessageInboxBridge] with the JS hybrid object. Configuration is persisted
 * before this service is ever bound, so capture keeps working with the app closed.
 */
class SanQuincenaNotificationListener : NotificationListenerService() {
  companion object {
    private const val HEX_DIGITS = "0123456789abcdef"
    private const val MAX_CACHED_LABELS = 512
  }

  // PackageManager lookups are Binder IPC; the label of an installed app does
  // not change in practice, and the whitelist this service resolves is small.
  private val appLabelCache = ConcurrentHashMap<String, String>()

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    val statusBarNotification = sbn ?: return
    if (!MessageInboxBridge.isCaptureEnabled(this)) return
    val packageName = statusBarNotification.packageName
    if (!MessageInboxBridge.isPackageAllowed(this, packageName) && !isDebugTestPackage(packageName)) {
      return
    }
    val notification = statusBarNotification.notification ?: return

    val extras = notification.extras ?: Bundle.EMPTY
    val title = extras.text(Notification.EXTRA_TITLE)
    val body = buildBody(extras) ?: return
    val receivedAtMillis =
      statusBarNotification.postTime.takeIf { it > 0L } ?: System.currentTimeMillis()
    val dedupeKey =
      buildDedupeKey(
        key = statusBarNotification.key ?: "$packageName:${statusBarNotification.id}",
        title = title,
        body = body,
        postTime = receivedAtMillis,
      )
    val message =
      CapturedMessage(
        id = UUID.nameUUIDFromBytes(dedupeKey.toByteArray(StandardCharsets.UTF_8)).toString(),
        dedupeKey = dedupeKey,
        issuerHint = appLabel(packageName) ?: packageName,
        title = title,
        body = body,
        receivedAtMillis = receivedAtMillis,
      )
    if (MessageInboxBridge.append(this, message)) {
      MessageInboxBridge.notifyMessagesCaptured()
    }
  }

  /**
   * Messaging apps post a conversation notification with the whole thread in
   * EXTRA_MESSAGES. Only the newest line is a capture: joining the history
   * would re-analyze old bank SMS every time a new message arrives.
   */
  private fun buildBody(extras: Bundle): String? {
    latestMessageText(extras)?.let { return it }
    val parts = LinkedHashSet<String>()
    extras.text(Notification.EXTRA_TEXT)?.let(parts::add)
    extras.text(Notification.EXTRA_BIG_TEXT)?.let(parts::add)
    extras.text(Notification.EXTRA_SUB_TEXT)?.let(parts::add)
    if (parts.isEmpty()) return null
    return parts.joinToString("\n")
  }

  /**
   * Newest line of a MessagingStyle thread. The bundle array is usually ordered
   * oldest first, but that is not guaranteed, so compare timestamps and keep the
   * later entry on ties.
   */
  @Suppress("DEPRECATION")
  private fun latestMessageText(extras: Bundle): String? {
    val raw = extras.get(Notification.EXTRA_MESSAGES) ?: return null
    val bundles =
      when (raw) {
        is Bundle -> raw.getParcelableArray("messages")?.toList().orEmpty()
        is Array<*> -> raw.toList()
        else -> emptyList()
      }
    var latest: Pair<String, Long>? = null
    for (item in bundles) {
      val bundle = item as? Bundle ?: continue
      val text =
        bundle.getCharSequence("text")?.toString()?.trim()?.takeIf { it.isNotEmpty() } ?: continue
      val time = bundle.getLong("time", 0L)
      if (latest == null || time >= latest.second) latest = text to time
    }
    return latest?.first
  }

  /** Debug-only QA hook: lets adb shell post a notification without user setup. */
  private fun isDebugTestPackage(packageName: String): Boolean {
    if (packageName != "com.android.shell") return false
    return (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
  }

  private fun appLabel(packageName: String): String? {
    appLabelCache[packageName]?.let { return it }
    val label =
      try {
        val info = packageManager.getApplicationInfo(packageName, 0)
        packageManager.getApplicationLabel(info).toString().trim().takeIf { it.isNotEmpty() }
      } catch (_: Exception) {
        null
      }
    if (label != null) {
      if (appLabelCache.size >= MAX_CACHED_LABELS) appLabelCache.clear()
      appLabelCache[packageName] = label
    }
    return label
  }

  private fun buildDedupeKey(key: String, title: String?, body: String, postTime: Long): String {
    val digest = MessageDigest.getInstance("SHA-1")
    val hashBytes =
      digest.digest("${title.orEmpty()}\n$body".toByteArray(StandardCharsets.UTF_8))
    val hash = StringBuilder(hashBytes.size * 2)
    for (byte in hashBytes) {
      val value = byte.toInt() and 0xFF
      hash.append(HEX_DIGITS[value ushr 4]).append(HEX_DIGITS[value and 0x0F])
    }
    return "$key|$hash|$postTime"
  }

  private fun Bundle.text(key: String): String? =
    getCharSequence(key)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
}
