package com.margelo.nitro.app.reminders

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * Android 16 promoted ongoing ("live update") surface. One slot only: JS
 * publishes the current LiveStateV1 and this object renders it, refreshes the
 * remaining-time text hourly without a JS runtime, and tears itself down at
 * the end-of-day boundary. Anything unsupported is a silent no-op: the plain
 * 9:00 reminder remains the fallback.
 */
object ReminderLive {
  const val CHANNEL_LIVE_ID = "sanquincena.live"
  private const val PREFS = "sanquincena.live"
  private const val KEY_STATE = "state_json"
  private const val KEY_ENDS_AT = "ends_at_millis"
  private const val NOTIFICATION_ID = 424_242
  private const val ACTION_REFRESH = "sanquincena.live.refresh"
  private const val ACTION_END = "sanquincena.live.end"
  const val ACTION_UNPIN = "sanquincena.live.unpin"
  private const val REFRESH_REQUEST_CODE = 424_243
  private const val END_REQUEST_CODE = 424_244
  private const val UNPIN_REQUEST_CODE = 424_245
  private const val REFRESH_INTERVAL_MS = 60L * 60L * 1000L

  fun isSupported(): Boolean = Build.VERSION.SDK_INT >= 36

  fun canPost(context: Context): Boolean {
    if (!isSupported()) return false
    return runCatching {
      NotificationManagerCompat.from(context).canPostPromotedNotifications()
    }.getOrDefault(false)
  }

  fun openSettings(context: Context) {
    val intent =
      Intent(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
  }

  fun publish(context: Context, stateJson: String) {
    if (!isSupported()) return
    val state = runCatching { JSONObject(stateJson) }.getOrNull() ?: return
    val endsAtMillis = endOfDayMillis(state.optString("endsAtISO")) ?: return
    if (endsAtMillis <= System.currentTimeMillis()) {
      clear(context)
      return
    }
    context
      .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_STATE, stateJson)
      .putLong(KEY_ENDS_AT, endsAtMillis)
      .apply()
    ReminderScheduler.ensureChannel(context)
    ReminderScheduler.createChannelIfMissing(
      context.getSystemService(NotificationManager::class.java),
      CHANNEL_LIVE_ID,
      "Avisos fijados",
      NotificationManager.IMPORTANCE_DEFAULT,
      "Cuenta regresiva de pagos de hoy y progreso del cierre de quincena.",
    )
    // Promotion denied or unavailable: post nothing now, but keep the alarm
    // chain alive so granting the permission later in the day still surfaces
    // the live notification at the next refresh. The regular reminder the
    // same morning remains the fallback either way.
    if (canPost(context)) {
      runCatching {
        NotificationManagerCompat.from(context)
          .notify(NOTIFICATION_ID, buildNotification(context, state, endsAtMillis))
      }
    }
    scheduleRefresh(context, endsAtMillis)
    scheduleEnd(context, endsAtMillis)
  }

  fun refresh(context: Context) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val stateJson = prefs.getString(KEY_STATE, null) ?: return
    val endsAtMillis = prefs.getLong(KEY_ENDS_AT, 0L)
    if (endsAtMillis <= System.currentTimeMillis()) {
      clear(context)
      return
    }
    val state = runCatching { JSONObject(stateJson) }.getOrNull() ?: return
    if (!canPost(context)) {
      // Keep the chain alive instead of dying here: a permission granted
      // mid-day surfaces on a later refresh.
      scheduleRefresh(context, endsAtMillis)
      scheduleEnd(context, endsAtMillis)
      return
    }
    runCatching {
      NotificationManagerCompat.from(context)
        .notify(NOTIFICATION_ID, buildNotification(context, state, endsAtMillis))
    }
    scheduleRefresh(context, endsAtMillis)
    scheduleEnd(context, endsAtMillis)
  }

  /** Re-posts today's persisted live state after reboot/update and re-arms alarms. */
  fun restore(context: Context) {
    if (!isSupported()) return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val stateJson = prefs.getString(KEY_STATE, null) ?: return
    val endsAtMillis = prefs.getLong(KEY_ENDS_AT, 0L)
    if (endsAtMillis <= System.currentTimeMillis()) {
      clear(context)
      return
    }
    val state = runCatching { JSONObject(stateJson) }.getOrNull() ?: run {
      clear(context)
      return
    }
    ReminderScheduler.ensureChannel(context)
    ReminderScheduler.createChannelIfMissing(
      context.getSystemService(NotificationManager::class.java),
      CHANNEL_LIVE_ID,
      "Avisos fijados",
      NotificationManager.IMPORTANCE_DEFAULT,
      "Cuenta regresiva de pagos de hoy y progreso del cierre de quincena.",
    )
    if (canPost(context)) {
      runCatching {
        NotificationManagerCompat.from(context)
          .notify(NOTIFICATION_ID, buildNotification(context, state, endsAtMillis))
      }
    }
    scheduleRefresh(context, endsAtMillis)
    scheduleEnd(context, endsAtMillis)
  }

  fun clear(context: Context) {
    cancelAlarm(context, REFRESH_REQUEST_CODE, ACTION_REFRESH)
    cancelAlarm(context, END_REQUEST_CODE, ACTION_END)
    runCatching { NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID) }
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
  }

  private fun buildNotification(
    context: Context,
    state: JSONObject,
    endsAtMillis: Long,
  ): android.app.Notification {
    val title = state.optString("title").ifBlank { "SanQuincena" }
    val body = state.optString("body")
    val deepLink = state.optString("deepLink").ifBlank { "hoy" }
    val actionJson = state.optJSONObject("action")?.toString() ?: ""
    val progress = state.optJSONObject("progress")

    val launchIntent =
      context.packageManager.getLaunchIntentForPackage(context.packageName)
        ?: Intent()
    launchIntent.putExtra(ReminderScheduler.EXTRA_DEEP_LINK, deepLink)
    launchIntent.addFlags(
      Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP,
    )
    val contentPending =
      PendingIntent.getActivity(
        context,
        NOTIFICATION_ID,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val payPending =
      if (actionJson.isEmpty()) {
        null
      } else {
        val payIntent =
          Intent(launchIntent).apply {
            action = "sanquincena.live:mark_paid"
            removeExtra(ReminderScheduler.EXTRA_DEEP_LINK)
            putExtra(ReminderScheduler.EXTRA_ACTION, actionJson)
          }
        PendingIntent.getActivity(
          context,
          NOTIFICATION_ID + 1,
          payIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
    val unpinIntent = Intent(context, LiveUnpinReceiver::class.java).setAction(ACTION_UNPIN)
    val unpinPending =
      PendingIntent.getBroadcast(
        context,
        UNPIN_REQUEST_CODE,
        unpinIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )

    val icon =
      context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_dialog_info
    val builder =
      NotificationCompat.Builder(context, CHANNEL_LIVE_ID)
        .setSmallIcon(icon)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setAutoCancel(false)
        .setContentIntent(contentPending)
        .setWhen(endsAtMillis)
        .setShowWhen(true)
        .setShortCriticalText(shortTextFor(state, endsAtMillis))
        .setRequestPromotedOngoing(true)
    if (progress != null) {
      val total = progress.optInt("total")
      val done = progress.optInt("done")
      if (total > 0) builder.setProgress(total, done, false)
    }
    if (payPending != null) {
      builder.addAction(android.R.drawable.checkbox_on_background, "Marcar pagado", payPending)
    }
    builder.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Desfijar", unpinPending)
    return builder.build()
  }

  private fun shortTextFor(state: JSONObject, endsAtMillis: Long): String {
    if (state.optString("kind") != "due_today") {
      return state.optString("shortText")
    }
    val remainingMs = endsAtMillis - System.currentTimeMillis()
    if (remainingMs > 2 * 60 * 60 * 1000L) return state.optString("shortText")
    val minutes = (remainingMs / (60 * 1000L)).coerceAtLeast(1)
    return if (minutes >= 60) "Faltan ${minutes / 60} h" else "Faltan $minutes min"
  }

  private fun endOfDayMillis(dateISO: String): Long? {
    val formatter = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { isLenient = false }
    val date = runCatching { formatter.parse(dateISO.trim()) }.getOrNull() ?: return null
    return Calendar.getInstance().apply {
      time = date
      set(Calendar.HOUR_OF_DAY, 23)
      set(Calendar.MINUTE, 59)
      set(Calendar.SECOND, 59)
      set(Calendar.MILLISECOND, 999)
    }.timeInMillis
  }

  private fun alarmPending(context: Context, requestCode: Int, action: String): PendingIntent {
    val receiver =
      when (action) {
        ACTION_REFRESH -> LiveRefreshReceiver::class.java
        ACTION_END -> LiveEndReceiver::class.java
        else -> LiveUnpinReceiver::class.java
      }
    val intent = Intent(context, receiver).setAction(action)
    return PendingIntent.getBroadcast(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun scheduleRefresh(context: Context, endsAtMillis: Long) {
    val next = System.currentTimeMillis() + REFRESH_INTERVAL_MS
    if (next >= endsAtMillis) return
    val manager = context.getSystemService(AlarmManager::class.java)
    runCatching {
      manager.setAndAllowWhileIdle(
        AlarmManager.RTC_WAKEUP,
        next,
        alarmPending(context, REFRESH_REQUEST_CODE, ACTION_REFRESH),
      )
    }
  }

  private fun scheduleEnd(context: Context, endsAtMillis: Long) {
    val manager = context.getSystemService(AlarmManager::class.java)
    runCatching {
      manager.setAndAllowWhileIdle(
        AlarmManager.RTC_WAKEUP,
        endsAtMillis,
        alarmPending(context, END_REQUEST_CODE, ACTION_END),
      )
    }
  }

  private fun cancelAlarm(context: Context, requestCode: Int, action: String) {
    val receiver =
      when (action) {
        ACTION_REFRESH -> LiveRefreshReceiver::class.java
        ACTION_END -> LiveEndReceiver::class.java
        else -> LiveUnpinReceiver::class.java
      }
    val intent = Intent(context, receiver).setAction(action)
    val pending =
      PendingIntent.getBroadcast(
        context,
        requestCode,
        intent,
        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
      )
    if (pending != null) {
      context.getSystemService(AlarmManager::class.java).cancel(pending)
      pending.cancel()
    }
  }
}

class LiveRefreshReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    ReminderLive.refresh(context)
  }
}

class LiveEndReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    ReminderLive.clear(context)
  }
}

class LiveUnpinReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    ReminderLive.clear(context)
  }
}