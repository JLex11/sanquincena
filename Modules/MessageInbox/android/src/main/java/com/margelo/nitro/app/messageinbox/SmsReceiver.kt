package com.margelo.nitro.app.messageinbox

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import java.nio.charset.StandardCharsets
import java.util.UUID

/**
 * Captures bank SMS directly from the system.
 *
 * Android 15 redacts MessagingStyle notifications for untrusted listeners, so on
 * modern devices the messaging-app route cannot see SMS content. This receiver
 * feeds the same JSONL queue as [SanQuincenaNotificationListener]; it only runs
 * while the user enabled SMS capture and the RECEIVE_SMS permission is granted.
 */
class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    if (!MessageInboxBridge.isSmsCaptureEnabled(context)) return
    val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)?.toList().orEmpty()
    if (parts.isEmpty()) return
    val sender = parts.firstNotNullOfOrNull { it.originatingAddress?.trim()?.ifEmpty { null } }
    val body = parts.joinToString(separator = "") { it.messageBody.orEmpty() }.trim()
    if (body.isEmpty()) return
    val receivedAtMillis =
      parts.map { it.timestampMillis }.filter { it > 0L }.minOrNull() ?: System.currentTimeMillis()
    val dedupeKey = "sms|${sender.orEmpty()}|$receivedAtMillis|${body.hashCode()}"
    val message =
      CapturedMessage(
        id = UUID.nameUUIDFromBytes(dedupeKey.toByteArray(StandardCharsets.UTF_8)).toString(),
        dedupeKey = dedupeKey,
        issuerHint = sender,
        title = sender,
        body = body,
        receivedAtMillis = receivedAtMillis,
      )
    if (MessageInboxBridge.append(context, message)) {
      MessageInboxBridge.notifyMessagesCaptured()
    }
  }
}
