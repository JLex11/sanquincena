package com.margelo.nitro.app.systemassistant

import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

class HybridSystemAssistant : HybridSystemAssistantSpec() {
  private val context get() = AndroidHost.context

  override fun isSupported(): Boolean = true

  override fun publishSnapshotJson(snapshotJson: String) {
    SystemAssistantBridge.publishSnapshotJson(context, snapshotJson)
  }

  override fun takePendingCommandsJson(): String =
    SystemAssistantBridge.takePendingCommandsJson(context)

  override fun clearPendingCommands() {
    SystemAssistantBridge.clearPendingCommands(context)
  }

  override fun setOnCommandsEnqueued(callback: Callback<() -> Unit>) {
    SystemAssistantBridge.addCommandsEnqueuedCallback(callback)
  }

  override fun clearOnCommandsEnqueued() {
    SystemAssistantBridge.clearCommandsEnqueuedCallbacks()
  }

  override fun setOnAppResumed(callback: Callback<() -> Unit>) {
    SystemAssistantResumeBridge.add(callback)
  }

  override fun clearOnAppResumed() {
    SystemAssistantResumeBridge.clear()
  }

  companion object : HybridSystemAssistantSpec.Companion {
    override fun constructor() = HybridSystemAssistant()
  }
}
