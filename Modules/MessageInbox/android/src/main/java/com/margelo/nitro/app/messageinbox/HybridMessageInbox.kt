package com.margelo.nitro.app.messageinbox

import android.content.Intent
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

class HybridMessageInbox : HybridMessageInboxSpec() {
  private val context get() = AndroidHost.context

  override fun isSupported(): Boolean = true

  override fun hasNotificationAccess(): Boolean =
    NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

  override fun openNotificationAccessSettings() {
    val intent =
      Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
  }

  override fun setCaptureEnabled(enabled: Boolean) {
    MessageInboxBridge.setCaptureEnabled(context, enabled)
  }

  override fun setAllowedPackagesJson(packagesJson: String) {
    MessageInboxBridge.setAllowedPackagesJson(context, packagesJson)
  }

  override fun takeCapturedMessages(): String = MessageInboxBridge.takeCapturedMessages(context)

  override fun setOnMessagesCaptured(callback: Callback<() -> Unit>) {
    MessageInboxBridge.addCaptureCallback(callback)
  }

  override fun clearOnMessagesCaptured() {
    MessageInboxBridge.clearCaptureCallbacks()
  }

  override fun setOnAppResumed(callback: Callback<() -> Unit>) {
    MessageInboxResumeBridge.add(callback)
  }

  override fun clearOnAppResumed() {
    MessageInboxResumeBridge.clear()
  }

  override fun clearCapturedMessages() {
    MessageInboxBridge.clearCapturedMessages(context)
  }

  companion object : HybridMessageInboxSpec.Companion {
    override fun constructor() = HybridMessageInbox()
  }
}
