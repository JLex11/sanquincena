package com.margelo.nitro.app.quickaddoverlay

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Lets the main app tell its JS runtime that another process wrote to the store.
 * The callback lives in the main process; the overlay process only writes data.
 */
object QuickAddOverlayResumeBridge {
  private val callbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()

  fun add(callback: Callback<() -> Unit>) {
    callbacks.add(callback)
  }

  fun clear() {
    callbacks.clear()
  }

  fun notifyMainAppResumed() {
    for (callback in callbacks) callback.callOnUI()
  }
}
