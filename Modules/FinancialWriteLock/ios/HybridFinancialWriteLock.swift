internal import NitroModules

final class HybridFinancialWriteLock: HybridFinancialWriteLockSpec {
  // The overlay and notification processes exist only on Android.
  func tryAcquire() throws -> Bool { true }
  func release() throws {}
}
