package com.sanquincena

import android.provider.Settings
import com.margelo.nitro.app.messageinbox.MessageInboxResumeBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayResumeBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayService
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  override fun onResume() {
    super.onResume()
    // The overlay process may have written to MMKV while this app was paused.
    QuickAddOverlayResumeBridge.notifyMainAppResumed()
    // Drain bank notifications captured while the app was in the background.
    MessageInboxResumeBridge.notifyMainAppResumed()
    QuickAddOverlayService.broadcastAppForeground(this, true)
    // Starting here (instead of from JS before the window is focused) is always a
    // foreground start and survives app restarts.
    if (QuickAddOverlayService.isEnabled(this) && Settings.canDrawOverlays(this)) {
      QuickAddOverlayService.start(
        this,
        true,
        intent.getStringExtra("NitroUIDevServerURL"),
      )
    }
  }

  override fun onStop() {
    QuickAddOverlayService.broadcastAppForeground(this, false)
    super.onStop()
  }
}
