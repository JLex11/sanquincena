package com.sanquincena

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import com.margelo.nitro.app.messageinbox.MessageInboxResumeBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayResumeBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayService
import com.margelo.nitro.app.receiptscanner.ReceiptShareBridge
import com.margelo.nitro.app.systemassistant.SystemAssistantResumeBridge
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  companion object {
    /** NitroUI's launch extra that tells the overlay process where the dev server is. */
    private const val DEV_SERVER_URL_EXTRA = "NitroUIDevServerURL"
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // The share sheet opens SanQuincena here; the bridge imports the images off
    // the main thread and queues them for JS.
    ReceiptShareBridge.handleIntent(this, intent)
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
    ReceiptShareBridge.handleIntent(this, intent)
  }

  override fun onResume() {
    super.onResume()
    // The overlay process may have written to MMKV while this app was paused.
    QuickAddOverlayResumeBridge.notifyMainAppResumed()
    // Drain bank notifications captured while the app was in the background.
    MessageInboxResumeBridge.notifyMainAppResumed()
    // A share imported before JS subscribed still waits in the native queue.
    ReceiptShareBridge.notifyIfPending(applicationContext)
    // Drain system assistant commands queued while the app was in the background.
    SystemAssistantResumeBridge.notifyMainAppResumed()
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
    QuickAddOverlayService.broadcastAppForeground(this, false)
    super.onStop()
  }
}
