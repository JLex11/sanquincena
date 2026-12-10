package com.margelo.nitro.app.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * AlarmManager forgets every scheduled alarm when the device reboots or the app
 * is updated. Re-schedule the last persisted plan instead of waiting for JS.
 */
class ReminderBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      "android.intent.action.QUICKBOOT_POWERON",
      -> {
        ReminderScheduler.reschedule(context)
        // Live surfaces do not survive reboot either: re-post today's state
        // (if any) and re-arm its refresh/end alarms from persisted prefs.
        ReminderLive.restore(context)
      }
    }
  }
}
