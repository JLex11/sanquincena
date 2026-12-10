import Foundation
import NitroModules

final class HybridMessageInbox: HybridMessageInboxSpec {
  func isSupported() -> Bool { false }
  func hasNotificationAccess() -> Bool { false }
  func openNotificationAccessSettings() {}
  func setCaptureEnabled(enabled: Bool) {}
  func setAllowedPackagesJson(packagesJson: String) {}
  func takeCapturedMessages() -> String { "[]" }
  func setOnMessagesCaptured(callback: @escaping () -> Void) {}
  func clearOnMessagesCaptured() {}
  func setOnAppResumed(callback: @escaping () -> Void) {}
  func clearOnAppResumed() {}
  func clearCapturedMessages() {}

  func listMessagingApps() -> [MessagingApp] { [] }

  func hasSmsPermission() -> Bool { false }

  func requestSmsPermission() {}

  func setSmsCaptureEnabled(enabled: Bool) {}
  func takeSharedTexts() -> String { "[]" }
  func setOnSharedTextsAvailable(callback: @escaping () -> Void) {}
  func clearOnSharedTextsAvailable() {}
}