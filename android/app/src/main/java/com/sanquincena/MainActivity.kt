package com.sanquincena

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.os.Build
import android.os.SystemClock
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import com.margelo.nitro.app.messageinbox.InboxPromptBridge
import com.margelo.nitro.app.messageinbox.MessageInboxResumeBridge
import com.margelo.nitro.app.messageinbox.TextShareBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayResumeBridge
import com.margelo.nitro.app.quickaddoverlay.ShortcutBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayService
import com.margelo.nitro.app.reminders.ReminderResumeBridge
import com.margelo.nitro.app.sidebarback.SidebarBackBridge
import com.margelo.nitro.app.receiptscanner.ReceiptShareBridge
import com.margelo.nitro.app.systemassistant.SystemAssistantResumeBridge
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  companion object {
    /** NitroUI's launch extra that tells the overlay process where the dev server is. */
    private const val DEV_SERVER_URL_EXTRA = "NitroUIDevServerURL"
    /** Set by an inbox prompt body so JS opens the inbox instead of the home screen. */
    private const val INBOX_OPEN_EXTRA = "com.sanquincena.inbox.OPEN"
    private const val EXIT_BACK_WINDOW_MS = 2_000L
  }

  private var lastExitBackAt: Long? = null
  private var replaced = false
  private var exitToast: Toast? = null
  private val exitBackCallback = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      val now = SystemClock.elapsedRealtime()
      val previous = lastExitBackAt
      if (previous != null && now - previous <= EXIT_BACK_WINDOW_MS) {
        clearExitBackPrompt()
        // Let Android perform its normal task/back behavior on the second press.
        isEnabled = false
        try {
          onBackPressedDispatcher.onBackPressed()
        } finally {
          isEnabled = true
        }
      } else {
        lastExitBackAt = now
        exitToast?.cancel()
        exitToast = Toast.makeText(this@MainActivity, "Pulsa Atrás otra vez para salir", Toast.LENGTH_SHORT)
        exitToast?.show()
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    releaseFinishingHost()
    // SanQuincenaApplication.onCreate() already sets the night mode before
    // attachBaseContext() runs; re-sync here in case preferences changed while
    // the process stayed alive without an Activity.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      SanQuincenaApplication.applyStoredNightMode(this)
    }
    // Keep this fallback at the bottom of the Activity's dispatcher for its entire lifetime.
    // A lifecycle-bound callback is re-added on START after NitroUI's fragment callbacks.
    onBackPressedDispatcher.addCallback(exitBackCallback)
    super.onCreate(savedInstanceState)
    // The share sheet opens SanQuincena here; the bridge imports the images off
    // the main thread and queues them for JS. Text/shortcut bridges run first:
    // ReceiptShareBridge consumes (clears) the intent action when it handles it.
    TextShareBridge.handleIntent(this, intent)
    ShortcutBridge.handleIntent(this, intent)
    ReceiptShareBridge.handleIntent(this, intent)
    // A prompt body may have opened the app; leave the request for JS to drain.
    handleInboxPromptIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    // This Activity is `singleTask`, so a new share replaces the intent it was
    // created with. Carry the dev server URL over or debug builds would lose it.
    if (!intent.hasExtra(DEV_SERVER_URL_EXTRA)) {
      this.intent?.getStringExtra(DEV_SERVER_URL_EXTRA)?.let { url ->
        intent.putExtra(DEV_SERVER_URL_EXTRA, url)
      }
    }
    setIntent(intent)
    TextShareBridge.handleIntent(this, intent)
    ShortcutBridge.handleIntent(this, intent)
    ReceiptShareBridge.handleIntent(this, intent)
    handleInboxPromptIntent(intent)
  }

  override fun onResume() {
    super.onResume()
    // The overlay process may have written to MMKV while this app was paused.
    QuickAddOverlayResumeBridge.notifyMainAppResumed()
    // Drain bank notifications captured while the app was in the background.
    MessageInboxResumeBridge.notifyMainAppResumed()
    // Inbox prompts only exist while the app is off screen.
    InboxPromptBridge.setAppForeground(this, true)
    InboxPromptBridge.cancelAll(this)
    // A share imported before JS subscribed still waits in the native queue.
    ReceiptShareBridge.notifyIfPending(applicationContext)
    TextShareBridge.notifyIfPending(applicationContext)
    ShortcutBridge.notifyIfPending(applicationContext)
    // Drain system assistant commands queued while the app was in the background.
    SystemAssistantResumeBridge.notifyMainAppResumed()
    // A reminder notification may have opened the app; let JS read its deep link.
    ReminderResumeBridge.notifyMainAppResumed()
    // Fragments re-register their back callbacks on every ON_START; if the
    // sidebar is up, re-win predictive-back arbitration for this Activity.
    SidebarBackBridge.reassertForActivity(this)
    QuickAddOverlayService.broadcastAppForeground(this, true)
    // Starting here (instead of from JS before the window is focused) is always a
    // foreground start and survives app restarts.
    if (QuickAddOverlayService.isEnabled(this) && Settings.canDrawOverlays(this)) {
      QuickAddOverlayService.start(
        this,
        true,
        intent.getStringExtra(DEV_SERVER_URL_EXTRA),
      )
    }
  }

  override fun onStop() {
    clearExitBackPrompt()
    if (!replaced) {
      InboxPromptBridge.setAppForeground(this, false)
      QuickAddOverlayService.broadcastAppForeground(this, false)
    }
    super.onStop()
  }

  private fun releaseFinishingHost() {
    // A launcher CLEAR_TASK can create the replacement before Android destroys
    // the outgoing singleTask instance. Configuration changes retain their session.
    val previous = try {
      AndroidHost.activity as? MainActivity ?: return
    } catch (_: IllegalStateException) {
      // AndroidHost has no attached Activity on a cold start.
      return
    }
    if (!previous.isFinishing || previous.isChangingConfigurations) return
    previous.replaced = true
    AndroidHost.detach(previous, preserve = false)
    // NitroSession.onCleared clears the process-wide JS root. Run it now so
    // the outgoing Activity's delayed destruction cannot clear the new root.
    previous.viewModelStore.clear()
  }

  private fun clearExitBackPrompt() {
    lastExitBackAt = null
    exitToast?.cancel()
    exitToast = null
  }

  /**
   * Reads what an inbox prompt left on the intent: the dev server URL for the
   * overlay processes and the request to open the inbox instead of the home.
   */
  private fun handleInboxPromptIntent(intent: Intent?) {
    if (intent == null) return
    intent.getStringExtra(DEV_SERVER_URL_EXTRA)?.let { url ->
      InboxPromptBridge.setDevServerUrl(this, url)
    }
    if (intent.getBooleanExtra(INBOX_OPEN_EXTRA, false)) {
      intent.removeExtra(INBOX_OPEN_EXTRA)
      InboxPromptBridge.markOpenInboxRequested()
      InboxPromptBridge.notifyOpenInboxRequested()
    }
  }
}
