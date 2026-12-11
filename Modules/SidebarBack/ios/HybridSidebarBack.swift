internal import NitroModules

/// iOS has no system predictive-back progress to forward; the sidebar keeps
/// its own pan-driven preview there. Every method is a deliberate no-op.
final class HybridSidebarBack: HybridSidebarBackSpec {
  func setEnabled(enabled: Bool) throws {}

  func setOnBackProgress(callback: any Callback<(Double, String), Void>) throws {}

  func clearOnBackProgress() throws {}

  func setOnBackCancelled(callback: any Callback<(), Void>) throws {}

  func clearOnBackCancelled() throws {}

  func setOnBackCommitted(callback: any Callback<(), Void>) throws {}

  func clearOnBackCommitted() throws {}
}