package com.margelo.nitro.app.messageinbox

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Lets MainActivity tell its JS runtime that the app resumed, so the pending
 * notification queue can be drained without waiting for the next capture.
 */
object MessageInboxResumeBridge {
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
