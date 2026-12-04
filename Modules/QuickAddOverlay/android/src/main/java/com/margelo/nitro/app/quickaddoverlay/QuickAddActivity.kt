package com.margelo.nitro.app.quickaddoverlay

import android.os.Bundle
import com.margelo.nitro.navigation.OverlayNavigationMode
import com.margelo.nitroui.runtime.NitroActivity

/**
 * Hosts the translucent quick-add menu and its bottom sheets over whatever app
 * the user was in. It lives in the :quickadd process, never next to MainActivity.
 */
class QuickAddActivity : NitroActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    QuickAddOverlayState.isOverlayLaunch = true
    OverlayNavigationMode.transparentBackground = true
    super.onCreate(savedInstanceState)
  }

  override fun onDestroy() {
    QuickAddOverlayService.onOverlayClosed()
    super.onDestroy()
  }
}
