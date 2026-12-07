internal import Foundation
internal import NitroModules

final class HybridSystemAssistant: HybridSystemAssistantSpec {
  override init() throws {
    try super.init()
  }

  func isSupported() throws -> Bool {
    true
  }

  func publishSnapshotJson(snapshotJson: String) throws {
    SystemAssistantBridge.shared.publishSnapshotJson(snapshotJson)
  }

  func takePendingCommandsJson() throws -> String {
    SystemAssistantBridge.shared.takePendingCommandsJson()
  }

  func clearPendingCommands() throws {
    SystemAssistantBridge.shared.clearPendingCommands()
  }

  func setOnCommandsEnqueued(callback: any Callback<(), Void>) throws {
    SystemAssistantBridge.shared.addCommandsEnqueuedCallback(callback)
  }

  func clearOnCommandsEnqueued() throws {
    SystemAssistantBridge.shared.clearCommandsEnqueuedCallbacks()
  }

  func setOnAppResumed(callback: any Callback<(), Void>) throws {
    SystemAssistantBridge.shared.addResumeCallback(callback)
  }

  func clearOnAppResumed() throws {
    SystemAssistantBridge.shared.clearResumeCallbacks()
  }
}
