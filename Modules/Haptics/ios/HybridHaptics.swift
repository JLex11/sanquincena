internal import NitroModules
internal import UIKit

final class HybridHaptics: HybridHapticsSpec {
  static func isSupported() throws -> Bool {
    // iOS advertises haptics through the Taptic Engine; the system mutes the
    // generators on its own when the user turns off system haptics.
    return true
  }

  static func impact(kind: String) throws {
    let style: UIImpactFeedbackGenerator.FeedbackStyle
    switch kind {
    case "medium": style = .medium
    case "heavy": style = .heavy
    case "rigid": style = .rigid
    case "soft": style = .soft
    default: style = .light
    }
    let generator = UIImpactFeedbackGenerator(style: style)
    generator.prepare()
    generator.impactOccurred()
  }

  static func notification(kind: String) throws {
    let type: UINotificationFeedbackGenerator.FeedbackType
    switch kind {
    case "warning": type = .warning
    case "error": type = .error
    default: type = .success
    }
    let generator = UINotificationFeedbackGenerator()
    generator.prepare()
    generator.notificationOccurred(type)
  }

  static func selection() throws {
    let generator = UISelectionFeedbackGenerator()
    generator.prepare()
    generator.selectionChanged()
  }
}
