internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridTextInputKeyboard: HybridTextInputKeyboardSpec {
  func setKeyboardType(view: any HybridViewSpec, type: String) throws {
    let keyboardType: UIKeyboardType
    switch type {
    case "numeric":
      keyboardType = .numberPad
    case "decimal":
      keyboardType = .decimalPad
    default:
      keyboardType = .default
    }
    let nativeView = view.view
    if let field = nativeView as? UITextField {
      field.keyboardType = keyboardType
      if field.isFirstResponder { field.reloadInputViews() }
    } else if let textView = nativeView as? UITextView {
      textView.keyboardType = keyboardType
      if textView.isFirstResponder { textView.reloadInputViews() }
    }
  }
}
