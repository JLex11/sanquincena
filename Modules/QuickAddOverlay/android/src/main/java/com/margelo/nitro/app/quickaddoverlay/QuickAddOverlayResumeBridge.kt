package com.margelo.nitro.app.quickaddoverlay

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Each process signals its own JS runtime when its activity resumes.
 * The main app and :quickadd have separate callback sets.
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
