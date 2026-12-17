package com.margelo.nitro.app.localassistantmodel

import androidx.annotation.Keep

/**
 * JNI entry points into libLocalAssistantModel (LlamaBridgeJni.cpp ->
 * LlamaEngine). Every call is serialized by a mutex on the native side.
 */
object LlamaNativeBridge {

  init {
    // NitroUI links all app modules statically into libNitroUIRuntime.so.
    System.loadLibrary("NitroUIRuntime")
  }

  @Keep
  @JvmStatic
  external fun nativeLoad(modelPath: String, threads: Int): Boolean

  @Keep
  @JvmStatic
  external fun nativeWarmup(systemPrompt: String, batchThreads: Int): Boolean

  @Keep
  @JvmStatic
  external fun nativeEmbed(
    text: String,
    remainingMs: Long,
    batchThreads: Int,
  ): NativeEmbedResult

  @Keep
  @JvmStatic
  external fun nativeCancelInference()

  @Keep
  @JvmStatic
  external fun nativeUnload()

  @Keep
  @JvmStatic
  external fun nativeGetStatus(): NativeModelStatus

  @Keep
  @JvmStatic
  external fun nativeLastError(): String

  /** Called from JNI (LlamaBridgeJni.cpp) -- keep the signature in sync. */
  @Keep
  @JvmStatic
  fun fromNativeEmbed(
    ok: Boolean,
    vector: DoubleArray?,
    dimensions: Int,
    durationMs: Double,
    error: String,
  ): NativeEmbedResult =
    NativeEmbedResult(
      ok = ok,
      vector = vector ?: DoubleArray(0),
      dimensions = dimensions,
      durationMs = durationMs,
      error = error,
    )

  /** Called from JNI (LlamaBridgeJni.cpp) -- keep the signature in sync. */
  @Keep
  @JvmStatic
  fun fromNativeStatus(
    loaded: Boolean,
    activeThreads: Int,
    contextSize: Int,
    prefixCached: Boolean,
  ): NativeModelStatus =
    NativeModelStatus(
      loaded = loaded,
      activeThreads = activeThreads,
      contextSize = contextSize,
      prefixCached = prefixCached,
    )
}

/** Mirror of the C++ LlamaEmbeddingResult, as constructed over JNI. */
@Keep
data class NativeEmbedResult(
  val ok: Boolean,
  val vector: DoubleArray,
  val dimensions: Int,
  val durationMs: Double,
  val error: String,
)

/** Mirror of the C++ LlamaModelStatus, as constructed over JNI. */
@Keep
data class NativeModelStatus(
  val loaded: Boolean,
  val activeThreads: Int,
  val contextSize: Int,
  val prefixCached: Boolean,
)
