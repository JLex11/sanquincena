package com.margelo.nitro.app.reminders

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(ReminderScheduler.EXTRA_ID) ?: return
    val title = intent.getStringExtra(ReminderScheduler.EXTRA_TITLE) ?: "SanQuincena"
    val body = intent.getStringExtra(ReminderScheduler.EXTRA_BODY) ?: ""
    val deepLink = intent.getStringExtra(ReminderScheduler.EXTRA_DEEP_LINK) ?: "hoy"
    val actionJson = intent.getStringExtra(ReminderScheduler.EXTRA_ACTION) ?: ""
    val urgent = intent.getBooleanExtra(ReminderScheduler.EXTRA_URGENT, false)

    val launchIntent =
      context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    launchIntent.putExtra(ReminderScheduler.EXTRA_DEEP_LINK, deepLink)
    launchIntent.addFlags(
      Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP,
    )
    val contentIntent =
      PendingIntent.getActivity(
        context,
        id.hashCode(),
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val viewIntent =
      Intent(launchIntent).apply {
        action = "$id:view"
      }
    val viewPending =
      PendingIntent.getActivity(
        context,
        id.hashCode() + 2,
        viewIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val payIntent =
      if (actionJson.isEmpty()) {
        null
      } else {
        val intent =
          Intent(launchIntent).apply {
            action = "$id:mark_paid"
            removeExtra(ReminderScheduler.EXTRA_DEEP_LINK)
            putExtra(ReminderScheduler.EXTRA_ACTION, actionJson)
          }
        PendingIntent.getActivity(
          context,
          id.hashCode() + 1,
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
    val icon =
      context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_dialog_info

    ReminderScheduler.ensureChannel(context)
    val channelId =
      if (urgent) ReminderScheduler.CHANNEL_URGENT_ID else ReminderScheduler.CHANNEL_ID
    val builder =
      NotificationCompat.Builder(context, channelId)
        .setSmallIcon(icon)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setAutoCancel(true)
        .setContentIntent(contentIntent)
        .setPriority(
          if (urgent) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT
        )
    if (payIntent != null) {
      builder.addAction(android.R.drawable.checkbox_on_background, "Marcar pagado", payIntent)
    }
    val viewTitle =
      when (deepLink) {
        "deudas" -> "Ver deuda"
        "hoy" -> "Ver hoy"
        "business:payroll" -> "Ver nómina"
        else -> "Ver plan"
      }
    builder.addAction(android.R.drawable.ic_menu_view, viewTitle, viewPending)
    val notification = builder.build()
    runCatching {
      NotificationManagerCompat.from(context).notify(id.hashCode(), notification)
    }
  }
}