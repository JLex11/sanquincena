package com.margelo.nitro.app.accessibilitycontrol

import android.content.res.Resources
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.EditText
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView

class HybridAccessibilityControl : HybridAccessibilityControlSpec() {
  override fun configure(view: HybridViewSpec, label: String, role: String, enabled: Boolean, checked: Boolean, identifier: String, onActivate: Callback<() -> Unit>) {
    val native = (view as NativeView).nativeState.view
    native.contentDescription = label
    if (role == "text") {
      // Solo exponer el resource-id; el resto de la info del campo la pone la vista.
      if (identifier.isNotEmpty()) {
        native.setAccessibilityDelegate(textIdentifierDelegate(identifier))
      }
      return
    }
    native.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
    val delegate = delegateFor(role, enabled, checked, identifier)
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

  override fun isReduceMotionEnabled(): Boolean =
    runCatching {
      val scale = Settings.Global.getFloat(
        AndroidHost.context.contentResolver,
        Settings.Global.ANIMATOR_DURATION_SCALE,
        1f,
      )
      scale == 0f
    }.getOrDefault(false)

  override fun announce(view: HybridViewSpec, message: String) {
    val native = (view as NativeView).nativeState.view
    Handler(Looper.getMainLooper()).post {
      if (native.isAttachedToWindow && message.isNotBlank()) native.announceForAccessibility(message)
    }
  }

  companion object : HybridAccessibilityControlSpec.Companion {
    private fun textIdentifierDelegate(identifier: String): View.AccessibilityDelegate {
      return object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
          super.onInitializeAccessibilityNodeInfo(host, info)
          info.setViewIdResourceName("${host.context.packageName}:id/$identifier")
        }
      }
    }

    private fun createDelegate(role: String, enabled: Boolean, checked: Boolean, identifier: String = ""): View.AccessibilityDelegate {
      val isSwitch = role == "switch"
      val className = if (isSwitch) "android.widget.Switch" else "android.widget.Button"
      return object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
          super.onInitializeAccessibilityNodeInfo(host, info)
          info.className = className
          info.isEnabled = enabled
          if (identifier.isNotEmpty()) {
            info.setViewIdResourceName("${host.context.packageName}:id/$identifier")
          }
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

    private fun delegateFor(role: String, enabled: Boolean, checked: Boolean, identifier: String): View.AccessibilityDelegate {
      // Con identifier el delegate no se puede compartir: captura el id por vista.
      if (identifier.isNotEmpty()) {
        return createDelegate(role, enabled, checked, identifier)
      }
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
