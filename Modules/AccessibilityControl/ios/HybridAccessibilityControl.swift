internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridAccessibilityControl: HybridAccessibilityControlSpec {
  func configure(view: any HybridViewSpec, label: String, role: String, enabled: Bool, checked: Bool, identifier: String, onActivate: any Callback<(), Void>) throws {
    let nativeView = view.view
    nativeView.accessibilityLabel = label
    nativeView.accessibilityIdentifier = identifier.isEmpty ? nil : identifier
    if role == "text" { return }
    nativeView.isAccessibilityElement = true
    nativeView.accessibilityValue = role == "switch" ? (checked ? "Activado" : "Desactivado") : nil
    nativeView.accessibilityTraits = enabled ? .button : [.button, .notEnabled]
    if let host = nativeView as? any AccessibilityActivationHost {
      host.accessibilityActivationHandler = {
        guard enabled else { return false }
        do { try onActivate.callSync(); return true } catch { return false }
      }
    }
  }

  func getFontScale() throws -> Double {
    let scale = UIFontMetrics(forTextStyle: .body).scaledValue(for: 17.0) / 17.0
    guard scale.isFinite, scale > 0 else { return 1 }
    return scale
  }

  func isReduceMotionEnabled() throws -> Bool {
    UIAccessibility.isReduceMotionEnabled
  }

  func announce(view: any HybridViewSpec, message: String) throws {
    guard !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
    DispatchQueue.main.async {
      UIAccessibility.post(notification: .announcement, argument: message)
    }
  }

  func clear(view: any HybridViewSpec) throws {
    let nativeView = view.view
    if nativeView is UITextField || nativeView is UITextView {
      nativeView.accessibilityLabel = nil
      nativeView.accessibilityIdentifier = nil
      return
    }
    if let host = nativeView as? any AccessibilityActivationHost {
      host.accessibilityActivationHandler = nil
    }
    nativeView.isAccessibilityElement = false
    nativeView.accessibilityLabel = nil
    nativeView.accessibilityIdentifier = nil
    nativeView.accessibilityValue = nil
    nativeView.accessibilityTraits = []
  }
}
