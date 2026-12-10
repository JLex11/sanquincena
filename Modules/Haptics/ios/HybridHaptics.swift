internal import NitroModules
internal import UIKit

final class HybridHaptics: HybridHapticsSpec {
  // Reused generators: a tick can fire many times per second during scrubbing,
  // and allocating + preparing a fresh generator per tick is wasted work.
  // prepare() is still called before every use, which re-arms the same
  // instance the Taptic Engine already has loaded.
  private static let lightGenerator = UIImpactFeedbackGenerator(style: .light)
  private static let mediumGenerator = UIImpactFeedbackGenerator(style: .medium)
  private static let heavyGenerator = UIImpactFeedbackGenerator(style: .heavy)
  private static let rigidGenerator = UIImpactFeedbackGenerator(style: .rigid)
  private static let softGenerator = UIImpactFeedbackGenerator(style: .soft)
  private static let notificationGenerator = UINotificationFeedbackGenerator()
  private static let selectionGenerator = UISelectionFeedbackGenerator()

  static func isSupported() throws -> Bool {
    // iOS advertises haptics through the Taptic Engine; the system mutes the
    // generators on its own when the user turns off system haptics.
    return true
  }

  static func impact(kind: String) throws {
    let generator: UIImpactFeedbackGenerator
    switch kind {
    case "medium": generator = Self.mediumGenerator
    case "heavy": generator = Self.heavyGenerator
    case "rigid": generator = Self.rigidGenerator
    case "soft": generator = Self.softGenerator
    default: generator = Self.lightGenerator
    }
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
    Self.notificationGenerator.prepare()
    Self.notificationGenerator.notificationOccurred(type)
  }

  static func selection() throws {
    Self.selectionGenerator.prepare()
    Self.selectionGenerator.selectionChanged()
  }
}
