package com.margelo.nitro.app.textinputkeyboard

import android.content.Context
import android.text.InputType
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView

class HybridTextInputKeyboard : HybridTextInputKeyboardSpec() {
  override fun setKeyboardType(view: HybridViewSpec, type: String) {
    val native = (view as NativeView).nativeState.view
    val editor = native as? EditText ?: return
    val base = when (type) {
      "numeric" -> InputType.TYPE_CLASS_NUMBER
      "decimal" -> InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
      else -> InputType.TYPE_CLASS_TEXT
    }
    // Keep multiline fields multiline regardless of the requested keyboard.
    editor.inputType =
      if (editor.isSingleLine) base
      else base or InputType.TYPE_TEXT_FLAG_MULTI_LINE
    // If the field already owns the IME, some keyboards keep the previous
    // layout until the input connection restarts (iOS reloads inputViews).
    if (editor.hasFocus()) {
      val imm = editor.context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
      imm?.restartInput(editor)
    }
  }

  companion object : HybridTextInputKeyboardSpec.Companion {
    override fun constructor() = HybridTextInputKeyboard()
  }
}
