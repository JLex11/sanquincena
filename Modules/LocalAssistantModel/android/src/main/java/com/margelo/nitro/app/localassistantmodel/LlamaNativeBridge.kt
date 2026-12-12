package com.margelo.nitro.app.localassistantmodel

import androidx.annotation.Keep

/**
 * JNI entry points into libLocalAssistantModel (LlamaBridgeJni.cpp ->
 * LlamaEngine). Every call is serialized by a mutex on the native side.
 *
 * The result types are plain top-level data classes in this file so the
 * C++ factories below have a stable JVM signature to construct; the
 * Hybrid layer maps them onto the generated Nitro structs.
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
  external fun nativeInfer(
    systemPrompt: String,
    userPrompt: String,
    maxTokens: Int,
    remainingMs: Long,
    batchThreads: Int,
  ): NativeInferResult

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
  fun fromNativeInfer(
    ok: Boolean,
    json: String,
    durationMs: Double,
    prefillMs: Double,
    decodeMs: Double,
    tokensGenerated: Int,
    prefixCacheHit: Boolean,
    error: String,
  ): NativeInferResult =
    NativeInferResult(
      ok = ok,
      json = json,
      durationMs = durationMs,
      prefillMs = prefillMs,
      decodeMs = decodeMs,
      tokensGenerated = tokensGenerated,
      prefixCacheHit = prefixCacheHit,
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

/** Mirror of the C++ LlamaInferenceResult, as constructed over JNI. */
@Keep
data class NativeInferResult(
  val ok: Boolean,
  val json: String,
  val durationMs: Double,
  val prefillMs: Double,
  val decodeMs: Double,
  val tokensGenerated: Int,
  val prefixCacheHit: Boolean,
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
