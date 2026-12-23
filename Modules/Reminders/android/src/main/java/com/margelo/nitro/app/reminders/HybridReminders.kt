package com.margelo.nitro.app.reminders

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

class HybridReminders : HybridRemindersSpec() {
  private val context get() = AndroidHost.context
  private val activity get() = AndroidHost.activity

  override fun isSupported(): Boolean = true

  override fun hasPermission(): Boolean =
    NotificationManagerCompat.from(context).areNotificationsEnabled()

  override fun requestPermission() {
    val host = activity ?: return
    if (
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(
          host,
          Manifest.permission.POST_NOTIFICATIONS,
        ) != PackageManager.PERMISSION_GRANTED
    ) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val askedBefore = prefs.getBoolean(KEY_PERMISSION_ASKED, false)
      val rationale =
        ActivityCompat.shouldShowRequestPermissionRationale(
          host,
          Manifest.permission.POST_NOTIFICATIONS,
        )
      // Once Android stops showing the dialog, only Settings can grant it.
      if (askedBefore && !rationale) {
        openNotificationSettings()
        return
      }
      prefs.edit().putBoolean(KEY_PERMISSION_ASKED, true).apply()
      host.runOnUiThread {
        ActivityCompat.requestPermissions(
          host,
          arrayOf(Manifest.permission.POST_NOTIFICATIONS),
          PERMISSION_REQUEST_CODE,
        )
      }
      return
    }
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      openNotificationSettings()
    }
  }

  override fun openNotificationSettings() {
    val intent =
      Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
  }

  override fun sync(planJson: String) {
    ReminderScheduler.sync(context, planJson)
  }

  override fun cancelAll() {
    ReminderScheduler.cancelAll(context)
  }

  override fun takeOpenedDeepLink(): String {
    val intent = activity?.intent ?: return ""
    val link = intent.getStringExtra(ReminderScheduler.EXTRA_DEEP_LINK) ?: return ""
    intent.removeExtra(ReminderScheduler.EXTRA_DEEP_LINK)
    return link
  }

  override fun takeOpenedAction(): String {
    val intent = activity?.intent ?: return ""
    val action = intent.getStringExtra(ReminderScheduler.EXTRA_ACTION) ?: return ""
    intent.removeExtra(ReminderScheduler.EXTRA_ACTION)
    return action
  }

  override fun setOnReminderOpened(callback: Callback<() -> Unit>) {
    ReminderResumeBridge.add(callback)
  }

  override fun clearOnReminderOpened() {
    ReminderResumeBridge.clear()
  }

  override fun isLiveSupported(): Boolean = ReminderLive.isSupported()

  override fun canPostLiveUpdates(): Boolean = ReminderLive.canPost(context)

  override fun openLiveUpdateSettings() {
    ReminderLive.openSettings(context)
  }

  override fun publishLive(stateJson: String) {
    ReminderLive.publish(context, stateJson)
  }

  override fun clearLive() {
    ReminderLive.clear(context)
  }

  companion object : HybridRemindersSpec.Companion {
    private const val PERMISSION_REQUEST_CODE = 7401
    private const val PREFS = "sanquincena.reminders"
    private const val KEY_PERMISSION_ASKED = "permission_asked"

    override fun constructor() = HybridReminders()
  }
}