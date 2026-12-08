package com.margelo.nitro.app.reminders

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import java.util.concurrent.CopyOnWriteArraySet

/** Lets MainActivity wake JS after a notification opened or the app resumed. */
object ReminderResumeBridge {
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