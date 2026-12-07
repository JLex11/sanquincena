package com.margelo.nitro.app.systemassistant

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Lets MainActivity notify the live JS runtime on resume so any commands queued
 * by Jetpack AppFunctions while the app was closed are drained immediately.
 */
object SystemAssistantResumeBridge {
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
