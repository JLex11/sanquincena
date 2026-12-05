package com.margelo.nitro.app.messageinbox

import android.app.Notification
import android.content.pm.ApplicationInfo
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.UUID

/**
 * Captures bank notifications for the in-app inbox.
 *
 * It runs in the main process (no `android:process`), so it shares
 * [MessageInboxBridge] with the JS hybrid object. Configuration is persisted
 * before this service is ever bound, so capture keeps working with the app closed.
 */
class SanQuincenaNotificationListener : NotificationListenerService() {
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

  private fun buildBody(extras: Bundle): String? {
    val parts = LinkedHashSet<String>()
    extras.text(Notification.EXTRA_TEXT)?.let(parts::add)
    extras.text(Notification.EXTRA_BIG_TEXT)?.let(parts::add)
    extras.text(Notification.EXTRA_SUB_TEXT)?.let(parts::add)
    for (line in messageTexts(extras)) parts.add(line)
    if (parts.isEmpty()) return null
    return parts.joinToString("\n")
  }

  @Suppress("DEPRECATION")
  private fun messageTexts(extras: Bundle): List<String> {
    val raw = extras.get(Notification.EXTRA_MESSAGES) ?: return emptyList()
    val bundles =
      when (raw) {
        is Bundle -> raw.getParcelableArray("messages")?.toList().orEmpty()
        is Array<*> -> raw.toList()
        else -> emptyList()
      }
    return bundles.mapNotNull { item ->
      (item as? Bundle)?.getCharSequence("text")?.toString()?.trim()?.takeIf { it.isNotEmpty() }
    }
  }

  /** Debug-only QA hook: lets adb shell post a notification without user setup. */
  private fun isDebugTestPackage(packageName: String): Boolean {
    if (packageName != "com.android.shell") return false
    return (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
  }

  private fun appLabel(packageName: String): String? =
    try {
      val info = packageManager.getApplicationInfo(packageName, 0)
      packageManager.getApplicationLabel(info).toString().trim().takeIf { it.isNotEmpty() }
    } catch (_: Exception) {
      null
    }

  private fun buildDedupeKey(key: String, title: String?, body: String, postTime: Long): String {
    val digest = MessageDigest.getInstance("SHA-1")
    val hash =
      digest
        .digest("${title.orEmpty()}\n$body".toByteArray(StandardCharsets.UTF_8))
        .joinToString("") { byte -> "%02x".format(byte) }
    return "$key|$hash|$postTime"
  }

  private fun Bundle.text(key: String): String? =
    getCharSequence(key)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
}
