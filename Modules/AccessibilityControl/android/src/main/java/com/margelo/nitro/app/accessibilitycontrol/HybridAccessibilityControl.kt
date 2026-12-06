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
    val delegate = delegateFor(role, enabled, checked)
    native.setAccessibilityDelegate(delegate)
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
    private fun createDelegate(role: String, enabled: Boolean, checked: Boolean): View.AccessibilityDelegate {
      val isSwitch = role == "switch"
      val className = if (isSwitch) "android.widget.Switch" else "android.widget.Button"
      return object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
          super.onInitializeAccessibilityNodeInfo(host, info)
          info.className = className
          info.isEnabled = enabled
          if (isSwitch) {
            info.isCheckable = true
            info.isChecked = checked
          }
        }
      }
    }

    private val buttonEnabledDelegate = createDelegate("button", enabled = true, checked = false)
    private val buttonDisabledDelegate = createDelegate("button", enabled = false, checked = false)
    private val switchEnabledCheckedDelegate = createDelegate("switch", enabled = true, checked = true)
    private val switchEnabledUncheckedDelegate = createDelegate("switch", enabled = true, checked = false)
    private val switchDisabledCheckedDelegate = createDelegate("switch", enabled = false, checked = true)
    private val switchDisabledUncheckedDelegate = createDelegate("switch", enabled = false, checked = false)

    private fun delegateFor(role: String, enabled: Boolean, checked: Boolean): View.AccessibilityDelegate {
      if (role == "switch") {
        return when {
          enabled && checked -> switchEnabledCheckedDelegate
          enabled -> switchEnabledUncheckedDelegate
          checked -> switchDisabledCheckedDelegate
          else -> switchDisabledUncheckedDelegate
        }
      }
      return if (enabled) buttonEnabledDelegate else buttonDisabledDelegate
    }

    override fun constructor() = HybridAccessibilityControl()
  }
}
