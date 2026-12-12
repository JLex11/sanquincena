package com.sanquincena

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import androidx.appcompat.app.AppCompatDelegate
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
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  companion object {
    /** NitroUI's launch extra that tells the overlay process where the dev server is. */
    private const val DEV_SERVER_URL_EXTRA = "NitroUIDevServerURL"
    /** Set by an inbox prompt body so JS opens the inbox instead of the home screen. */
    private const val INBOX_OPEN_EXTRA = "com.sanquincena.inbox.OPEN"
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // SanQuincenaApplication.onCreate() already sets the night mode before
    // attachBaseContext() runs; re-sync here in case preferences changed while
    // the process stayed alive without an Activity.
    AppCompatDelegate.setDefaultNightMode(
      SanQuincenaApplication.nightModeFor(SanQuincenaApplication.storedThemeMode(this)),
    )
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
    InboxPromptBridge.setAppForeground(this, false)
    QuickAddOverlayService.broadcastAppForeground(this, false)
    SanQuincenaApplication.syncSystemNightMode(this)
    super.onStop()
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
