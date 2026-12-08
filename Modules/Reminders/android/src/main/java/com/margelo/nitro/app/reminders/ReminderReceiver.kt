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
    val icon =
      context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_dialog_info

    ReminderScheduler.ensureChannel(context)
    val notification =
      NotificationCompat.Builder(context, ReminderScheduler.CHANNEL_ID)
        .setSmallIcon(icon)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setAutoCancel(true)
        .setContentIntent(contentIntent)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .build()
    runCatching {
      NotificationManagerCompat.from(context).notify(id.hashCode(), notification)
    }
  }
}