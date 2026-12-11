package com.margelo.nitro.app.sidebarback

import com.margelo.nitro.core.Callback

class HybridSidebarBack : HybridSidebarBackSpec() {
  override fun setEnabled(enabled: Boolean) {
    SidebarBackBridge.setEnabled(enabled)
  }

  override fun setOnBackProgress(callback: Callback<(progress: Double, swipeEdge: String) -> Unit>) {
    SidebarBackBridge.addProgressCallback(callback)
  }

  override fun clearOnBackProgress() {
    SidebarBackBridge.clearProgressCallbacks()
  }

  override fun setOnBackCancelled(callback: Callback<() -> Unit>) {
    SidebarBackBridge.addCancelledCallback(callback)
  }

  override fun clearOnBackCancelled() {
    SidebarBackBridge.clearCancelledCallbacks()
  }

  override fun setOnBackCommitted(callback: Callback<() -> Unit>) {
    SidebarBackBridge.addCommittedCallback(callback)
  }

  override fun clearOnBackCommitted() {
    SidebarBackBridge.clearCommittedCallbacks()
  }

  companion object : HybridSidebarBackSpec.Companion {
    override fun constructor() = HybridSidebarBack()
  }
}