import Foundation
import NitroModules

final class HybridMessageInbox: HybridMessageInboxSpec {
  func isSupported() -> Bool { false }
  func hasNotificationAccess() -> Bool { false }
  func openNotificationAccessSettings() {}
  func setCaptureEnabled(enabled: Bool) {}
  func setAllowedPackagesJson(packagesJson: String) {}
  func takeCapturedMessages() -> String { "[]" }
  func setOnMessagesCaptured(callback: any Callback<(), Void>) {}
  func clearOnMessagesCaptured() {}
  func setOnAppResumed(callback: any Callback<(), Void>) {}
  func clearOnAppResumed() {}
  func clearCapturedMessages() {}

  func listMessagingApps() -> [MessagingApp] { [] }

  func hasSmsPermission() -> Bool { false }

  func requestSmsPermission() {}

  func setSmsCaptureEnabled(enabled: Bool) {}

  func isInboxActionLaunch() -> Bool { false }
  func getInboxActionRequest() -> String { "{}" }
  func finishInboxAction() {}
  func openInbox() {}
  func publishInboxPrompts(promptsJson: String, summaryJson: String) {}
  func cancelInboxPrompts(itemIdsJson: String) {}
  func cancelAllInboxPrompts() {}
  func takeInboxPromptActions() -> String { "[]" }
  func setOnInboxPromptActions(callback: any Callback<(), Void>) {}
  func clearOnInboxPromptActions() {}
  func canPostInboxPrompts() -> Bool { false }
  func requestInboxPromptPermission() {}
  func areInboxPromptsBlocked() -> Bool { false }
  func takeOpenInboxRequest() -> Bool { false }
  func setOnOpenInboxRequested(callback: any Callback<(), Void>) {}
  func clearOnOpenInboxRequested() {}

  func takeSharedTexts() -> String { "[]" }
  func setOnSharedTextsAvailable(callback: any Callback<(), Void>) {}
  func clearOnSharedTextsAvailable() {}
}