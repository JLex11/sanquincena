package com.margelo.nitro.app.messageinbox

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

class HybridMessageInbox : HybridMessageInboxSpec() {
  private val context get() = AndroidHost.context
  private val activity get() = AndroidHost.activity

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

  override fun listMessagingApps(): Array<MessagingApp> = MessagingApps.installed(context)

  override fun hasSmsPermission(): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECEIVE_SMS) ==
      PackageManager.PERMISSION_GRANTED

  override fun requestSmsPermission() {
    if (hasSmsPermission()) return
    val host = activity ?: return
    if (MessageInboxBridge.wasSmsPermissionAsked(context) &&
      !ActivityCompat.shouldShowRequestPermissionRationale(host, Manifest.permission.RECEIVE_SMS)
    ) {
      // Android stopped showing the dialog: only the app settings can grant it.
      openAppSettings()
      return
    }
    MessageInboxBridge.markSmsPermissionAsked(context)
    host.runOnUiThread {
      ActivityCompat.requestPermissions(
        host,
        arrayOf(Manifest.permission.RECEIVE_SMS),
        SMS_PERMISSION_REQUEST_CODE,
      )
    }
  }

  override fun setSmsCaptureEnabled(enabled: Boolean) {
    MessageInboxBridge.setSmsCaptureEnabled(context, enabled)
  }

  override fun isInboxActionLaunch(): Boolean = InboxActionActivity.isActionLaunch

  override fun getInboxActionRequest(): String = InboxPromptBridge.actionRequestJson()

  override fun finishInboxAction() {
    // Only the :inboxaction process owns the sheet; this is a no-op elsewhere.
    val host = activity
    if (host is InboxActionActivity) {
      host.resolveAndFinish()
    } else {
      host?.finish()
    }
  }

  override fun openInbox() {
    val intent =
      Intent()
        .setClassName(context.packageName, MAIN_ACTIVITY_CLASS)
        .addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        )
        .putExtra(InboxPromptBridge.EXTRA_OPEN_INBOX, true)
    runCatching { context.startActivity(intent) }
  }

  override fun publishInboxPrompts(promptsJson: String, summaryJson: String) {
    InboxPromptBridge.publish(context, promptsJson, summaryJson)
  }

  override fun cancelInboxPrompts(itemIdsJson: String) {
    InboxPromptBridge.cancel(context, itemIdsJson)
  }

  override fun cancelAllInboxPrompts() {
    InboxPromptBridge.cancelAll(context)
  }

  override fun takeInboxPromptActions(): String = InboxPromptBridge.takeActions(context)

  override fun setOnInboxPromptActions(callback: Callback<() -> Unit>) {
    InboxPromptBridge.addActionCallback(callback)
  }

  override fun clearOnInboxPromptActions() {
    InboxPromptBridge.clearActionCallbacks()
  }

  override fun canPostInboxPrompts(): Boolean = InboxPromptBridge.canPost(context)

  override fun requestInboxPromptPermission() {
    val host = activity ?: return
    InboxPromptBridge.requestPermission(host)
  }

  override fun areInboxPromptsBlocked(): Boolean = InboxPromptBridge.arePromptsBlocked(context)

  override fun takeOpenInboxRequest(): Boolean = InboxPromptBridge.takeOpenInboxRequest()

  override fun setOnOpenInboxRequested(callback: Callback<() -> Unit>) {
    InboxPromptBridge.addOpenInboxCallback(callback)
  }

  override fun clearOnOpenInboxRequested() {
    InboxPromptBridge.clearOpenInboxCallbacks()
  }

  override fun takeSharedTexts(): String = TextShareBridge.takeSharedTexts(context)

  override fun setOnSharedTextsAvailable(callback: Callback<() -> Unit>) {
    TextShareBridge.addCallback(callback)
  }

  override fun clearOnSharedTextsAvailable() {
    TextShareBridge.clearCallbacks()
  }

  private fun openAppSettings() {
    val intent =
      Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
  }

  companion object : HybridMessageInboxSpec.Companion {
    private const val SMS_PERMISSION_REQUEST_CODE = 4103
    private const val MAIN_ACTIVITY_CLASS = "com.sanquincena.MainActivity"

    override fun constructor() = HybridMessageInbox()
  }
}
