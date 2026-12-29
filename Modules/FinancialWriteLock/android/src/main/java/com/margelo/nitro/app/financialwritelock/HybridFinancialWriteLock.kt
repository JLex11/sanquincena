package com.margelo.nitro.app.financialwritelock

import com.margelo.nitro.renderer.AndroidHost
import java.io.File

class HybridFinancialWriteLock : HybridFinancialWriteLockSpec() {
  private val guard = FinancialFileLock()

  override fun tryAcquire(): Boolean =
    guard.tryAcquire(File(AndroidHost.context.filesDir, "financial-write.lock"))

  override fun release() = guard.release()

  companion object : HybridFinancialWriteLockSpec.Companion {
    override fun constructor() = HybridFinancialWriteLock()
  }
}
