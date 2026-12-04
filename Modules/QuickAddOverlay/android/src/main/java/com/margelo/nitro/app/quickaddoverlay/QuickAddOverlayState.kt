package com.margelo.nitro.app.quickaddoverlay

/** Process-local flags shared by the overlay Activity, the service and the JS bridge. */
object QuickAddOverlayState {
  @Volatile
  var isOverlayLaunch: Boolean = false
}
