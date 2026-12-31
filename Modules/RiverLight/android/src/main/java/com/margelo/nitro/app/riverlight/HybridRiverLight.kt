package com.margelo.nitro.app.riverlight

import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView

class HybridRiverLight : HybridRiverLightSpec() {
  override fun attach(target: HybridViewSpec, stop: Double, night: Boolean) {
    val host = (target as NativeView).nativeState.view
    if (host.foreground != null) return
    val light = RiverPulse(host, stop.toInt().coerceIn(0, 3), night)
    host.foreground = light
    light.start()
  }

  override fun detach(target: HybridViewSpec) {
    val host = (target as NativeView).nativeState.view
    val light = host.foreground as? RiverPulse ?: return
    light.dispose()
    host.foreground = null
  }

  companion object : HybridRiverLightSpec.Companion {
    override fun constructor() = HybridRiverLight()
  }
}
