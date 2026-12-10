package com.margelo.nitro.app.quickaddoverlay

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

class HybridQuickAddOverlay : HybridQuickAddOverlaySpec() {
  private val context get() = AndroidHost.context

  override fun isOverlayLaunch(): Boolean = QuickAddOverlayState.isOverlayLaunch

  override fun isOverlayRunning(): Boolean = QuickAddOverlayService.isRunning

  override fun canDrawOverlays(): Boolean = Settings.canDrawOverlays(context)

  override fun hasNotificationPermission(): Boolean {
    if (Build.VERSION.SDK_INT < 33) return true
    return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
      PackageManager.PERMISSION_GRANTED
  }

  override fun requestNotificationPermission() {
    if (Build.VERSION.SDK_INT < 33 || hasNotificationPermission()) return
    val activity = AndroidHost.activity
    activity.runOnUiThread {
      ActivityCompat.requestPermissions(
        activity,
        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
        4102,
      )
    }
  }

  override fun openOverlaySettings() {
    val intent =
      Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
  }

  override fun startOverlay(hidden: Boolean) {
    QuickAddOverlayService.setEnabled(context, true)
    val activity = AndroidHost.activity
    if (
      activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
        activity.hasWindowFocus()
    ) {
      QuickAddOverlayService.start(
        activity,
        hidden,
        activity.intent?.getStringExtra("NitroUIDevServerURL"),
      )
      return
    }
    // Starting a foreground service before the Activity is fully visible is denied as
    // a background start on Android 12+. Start as soon as the window has focus.
    val decor = activity.window.decorView
    val listener =
      object : android.view.ViewTreeObserver.OnWindowFocusChangeListener {
        override fun onWindowFocusChanged(hasFocus: Boolean) {
          if (!hasFocus) return
          if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
          decor.viewTreeObserver.removeOnWindowFocusChangeListener(this)
          QuickAddOverlayService.start(
            activity,
            hidden,
            activity.intent?.getStringExtra("NitroUIDevServerURL"),
          )
        }
      }
    decor.viewTreeObserver.addOnWindowFocusChangeListener(listener)
  }

  override fun setBubbleTheme(isDark: Boolean, background: String, foreground: String) {
    QuickAddOverlayService.setBubbleTheme(context, isDark, background, foreground)
  }

  override fun stopOverlay() {
    QuickAddOverlayService.setEnabled(context, false)
    QuickAddOverlayService.stop(context)
  }

  override fun finishOverlay() {
    val activity = AndroidHost.activity
    activity.runOnUiThread { activity.finish() }
  }

  override fun notifyOverlayReady() {
    QuickAddOverlayService.onOverlayReady()
  }

  override fun setAppForeground(foreground: Boolean) {
    QuickAddOverlayService.broadcastAppForeground(context, foreground)
  }

  override fun getAnchor(): String {
    return AndroidHost.activity.intent?.getStringExtra(QuickAddOverlayService.EXTRA_ANCHOR) ?: "{}"
  }

  override fun showToast(message: String) {
    Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
  }

  override fun setOnMainAppResumed(callback: Callback<() -> Unit>) {
    QuickAddOverlayResumeBridge.add(callback)
  }

  override fun clearOnMainAppResumed() {
    QuickAddOverlayResumeBridge.clear()
  }

  override fun takePendingShortcutAction(): String = ShortcutBridge.takePending(context)

  override fun setOnShortcutFired(callback: Callback<() -> Unit>) {
    ShortcutBridge.addCallback(callback)
  }

  override fun clearOnShortcutFired() {
    ShortcutBridge.clearCallbacks()
  }

  companion object : HybridQuickAddOverlaySpec.Companion {
    override fun constructor() = HybridQuickAddOverlay()
  }
}
