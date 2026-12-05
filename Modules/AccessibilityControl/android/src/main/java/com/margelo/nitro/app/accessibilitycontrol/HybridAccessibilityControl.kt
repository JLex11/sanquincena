package com.margelo.nitro.app.accessibilitycontrol

import android.content.res.Resources
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.EditText
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView

class HybridAccessibilityControl : HybridAccessibilityControlSpec() {
  override fun configure(view: HybridViewSpec, label: String, role: String, enabled: Boolean, checked: Boolean, onActivate: Callback<() -> Unit>) {
    val native = (view as NativeView).nativeState.view
    native.contentDescription = label
    if (role == "text") return
    native.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
    native.setAccessibilityDelegate(object : View.AccessibilityDelegate() {
      override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(host, info)
        info.className = if (role == "switch") "android.widget.Switch" else "android.widget.Button"
        info.isEnabled = enabled
        if (role == "switch") { info.isCheckable = true; info.isChecked = checked }
      }
    })
  }

  override fun clear(view: HybridViewSpec) {
    val native = (view as NativeView).nativeState.view
    if (native is EditText) {
      native.contentDescription = null
      return
    }
    native.setAccessibilityDelegate(null)
    native.contentDescription = null
    native.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
  }

  override fun getFontScale(): Double = Resources.getSystem().configuration.fontScale.toDouble()

  companion object : HybridAccessibilityControlSpec.Companion {
    override fun constructor() = HybridAccessibilityControl()
  }
}
