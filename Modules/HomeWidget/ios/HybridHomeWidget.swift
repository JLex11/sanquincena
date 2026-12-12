import Foundation
import NitroModules

/** Android-first: iOS needs a WidgetKit extension and an App Group. */
final class HybridHomeWidget: HybridHomeWidgetSpec {
  func isSupported() -> Bool { false }

  func update(snapshotJson: String) {}

  func clear() {}

  func updateMoto(snapshotJson: String) {}

  func clearMoto() {}
}