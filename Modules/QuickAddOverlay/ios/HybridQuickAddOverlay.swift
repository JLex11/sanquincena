import Foundation
import NitroModules

final class HybridQuickAddOverlay: HybridQuickAddOverlaySpec {
  func isOverlayLaunch() -> Bool { false }
  func isOverlayRunning() -> Bool { false }
  func canDrawOverlays() -> Bool { false }
  func hasNotificationPermission() -> Bool { true }
  func requestNotificationPermission() {}
  func openOverlaySettings() {}
  func startOverlay(hidden: Bool) {}
  func setBubbleTheme(isDark: Bool, background: String, foreground: String) {}
  func stopOverlay() {}
  func finishOverlay() {}
  func notifyOverlayReady() {}
  func setAppForeground(foreground: Bool) {}
  func getAnchor() -> String { "{}" }
  func showToast(message: String) {}
  func setOnMainAppResumed(callback: any Callback<(), Void>) {}
  func clearOnMainAppResumed() {}
  func takePendingShortcutAction() -> String { "[]" }
  func setOnShortcutFired(callback: any Callback<(), Void>) {}
  func clearOnShortcutFired() {}
}
