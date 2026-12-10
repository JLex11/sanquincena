package com.margelo.nitro.app.reminders

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * Schedules the JS reminder plan with AlarmManager. The plan is replaced as a
 * whole on every sync, so the native side never accumulates stale alarms.
 */
object ReminderScheduler {
  const val CHANNEL_ID = "sanquincena.reminders"
  const val CHANNEL_URGENT_ID = "sanquincena.reminders.urgent"
  const val EXTRA_ID = "sanquincena.reminder.id"
  const val EXTRA_TITLE = "sanquincena.reminder.title"
  const val EXTRA_BODY = "sanquincena.reminder.body"
  const val EXTRA_DEEP_LINK = "sanquincena.reminder.deepLink"
  const val EXTRA_ACTION = "sanquincena.reminder.action"
  const val EXTRA_URGENT = "sanquincena.reminder.urgent"
  private const val PREFS = "sanquincena.reminders"
  private const val KEY_IDS = "scheduled_ids"
  private const val KEY_PLAN = "plan_json"
  private const val REMINDER_HOUR = 9

  // In-memory copy of the last plan this process armed. It deliberately does
  // not compare against KEY_PLAN: that persisted value survives force-stop
  // and time-zone changes, which would wrongly skip re-arming after the
  // system dropped the alarms. A fresh process starts with null, so the
  // first JS sync always re-arms; reschedule() still forces via KEY_PLAN.
  @Volatile private var lastSyncedPlan: String? = null

  private fun prefs(context: Context) =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    // Channels are immutable once created, so each one is created on its own:
    // existing installs already have CHANNEL_ID and must still get the urgent one.
    createChannelIfMissing(
      manager,
      CHANNEL_ID,
      "Recordatorios",
      NotificationManager.IMPORTANCE_DEFAULT,
      "Pagos, corte de tarjeta, colchón y cierre de quincena.",
    )
    val remindersSilenced =
      manager.getNotificationChannel(CHANNEL_ID)?.importance ==
        NotificationManager.IMPORTANCE_NONE
    createChannelIfMissing(
      manager,
      CHANNEL_URGENT_ID,
      "Pagos de hoy y atrasados",
      if (remindersSilenced) NotificationManager.IMPORTANCE_NONE
      else NotificationManager.IMPORTANCE_HIGH,
      "Pagos que vencen hoy o ya están atrasados.",
    )
  }

  private fun createChannelIfMissing(
    manager: NotificationManager,
    id: String,
    name: String,
    importance: Int,
    description: String,
  ) {
    if (manager.getNotificationChannel(id) != null) return
    manager.createNotificationChannel(
      NotificationChannel(id, name, importance).apply { this.description = description }
    )
  }

  fun cancelAll(context: Context) {
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val ids = prefs(context).getStringSet(KEY_IDS, emptySet()) ?: emptySet()
    for (id in ids) {
      val intent = Intent(context, ReminderReceiver::class.java).setAction(id)
      val pending =
        PendingIntent.getBroadcast(
          context,
          id.hashCode(),
          intent,
          PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        )
      if (pending != null) {
        alarmManager.cancel(pending)
        pending.cancel()
      }
    }
    lastSyncedPlan = null
    prefs(context).edit().remove(KEY_IDS).remove(KEY_PLAN).apply()
  }

  fun sync(context: Context, planJson: String, force: Boolean = false) {
    // JS re-syncs the whole plan after almost every commit; re-arming every
    // AlarmManager alarm (N Binder IPCs on the main thread) for an identical
    // plan is pure waste. Boot/update restores pass force = true because the
    // system dropped the alarms even though the persisted plan is unchanged.
    if (!force && lastSyncedPlan == planJson) return
    cancelAll(context)
    ensureChannel(context)
    val array = runCatching { JSONArray(planJson) }.getOrNull() ?: return
    val formatter = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { isLenient = false }
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val scheduled = mutableSetOf<String>()

    for (index in 0 until array.length()) {
      val item = array.optJSONObject(index) ?: continue
      val id = item.optString("id")
      if (id.isBlank()) continue
      val dateISO = item.optString("dateISO")
      val date = runCatching { formatter.parse(dateISO) }.getOrNull() ?: continue
      val calendar =
        Calendar.getInstance().apply {
          time = date
          set(Calendar.HOUR_OF_DAY, REMINDER_HOUR)
          set(Calendar.MINUTE, 0)
          set(Calendar.SECOND, 0)
          set(Calendar.MILLISECOND, 0)
        }
      if (calendar.timeInMillis <= System.currentTimeMillis()) continue

      val intent =
        Intent(context, ReminderReceiver::class.java).apply {
          action = id
          putExtra(EXTRA_ID, id)
          putExtra(EXTRA_TITLE, item.optString("title"))
          putExtra(EXTRA_BODY, item.optString("body"))
          putExtra(EXTRA_DEEP_LINK, item.optString("deepLink"))
          putExtra(EXTRA_ACTION, item.optJSONObject("action")?.toString() ?: "")
          putExtra(EXTRA_URGENT, item.optString("urgency") == "high")
        }
      val pending =
        PendingIntent.getBroadcast(
          context,
          id.hashCode(),
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        alarmManager.setAndAllowWhileIdle(
          AlarmManager.RTC_WAKEUP,
          calendar.timeInMillis,
          pending,
        )
      } else {
        alarmManager.set(AlarmManager.RTC_WAKEUP, calendar.timeInMillis, pending)
      }
      scheduled.add(id)
    }
    prefs(context).edit().putStringSet(KEY_IDS, scheduled).putString(KEY_PLAN, planJson).apply()
    lastSyncedPlan = planJson
  }

  /**
   * Re-schedules the last plan persisted by JS. AlarmManager drops every alarm
   * when the device reboots or the app is updated, so the boot receiver relies
   * on this snapshot instead of waiting for the next JS sync.
   */
  fun reschedule(context: Context) {
    val planJson = prefs(context).getString(KEY_PLAN, null) ?: return
    if (planJson.isBlank()) return
    sync(context, planJson, force = true)
  }
}