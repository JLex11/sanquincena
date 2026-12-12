package com.margelo.nitro.app.localassistantmodel

/** Engine thread only. Alternate adjacent thread counts on real warm requests. */
internal class DecodeTuning {
  private val samples = mutableMapOf<Int, MutableList<Double>>()

  fun select(maxThreads: Int): Int {
    if (maxThreads <= 2) return 2
    val fast = samples[maxThreads].orEmpty()
    val lean = samples[maxThreads - 1].orEmpty()
    if (fast.size < 3 || lean.size < 3) {
      return if (fast.size <= lean.size) maxThreads else maxThreads - 1
    }
    // Prefer fewer workers when the median speedup falls within measurement noise.
    return if (fast.sorted()[1] < lean.sorted()[1] * 0.95) maxThreads else maxThreads - 1
  }

  fun observe(threads: Int, msPerToken: Double) {
    if (!msPerToken.isFinite() || msPerToken <= 0) return
    val timings = samples.getOrPut(threads) { mutableListOf() }
    if (timings.size < 3) timings.add(msPerToken)
  }
}
