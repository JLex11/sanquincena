#pragma once

#include <cstdint>
#include <atomic>
#include <memory>
#include <string>

namespace margelo::nitro::app::localassistantmodel {

/**
 * Outcome of one constrained inference. Mirrors the generated
 * LocalInferenceResult struct (nitrogen) field-for-field so the JNI
 * bridge can map it 1:1 without extra translation state.
 */
struct LlamaInferenceResult {
  bool ok = false;
  std::string json;
  double durationMs = 0.0;
  double prefillMs = 0.0;
  double decodeMs = 0.0;
  std::int32_t tokensGenerated = 0;
  bool prefixCacheHit = false;
  // Empty when ok is true; short snake_case diagnostic code otherwise
  // (model_not_loaded, llama_not_available, incomplete_json, ...).
  std::string error;
};

/** Live runtime state of the loaded model/context (no file info: the
 * Kotlin layer owns files/local-model/ and merges this in). */
struct LlamaModelStatus {
  bool loaded = false;
  std::int32_t activeThreads = 0;
  std::int32_t contextSize = 0;
  bool prefixCached = false;
};

/**
 * Thread-safe llama.cpp engine for the Gemma 3 270M GGUF.
 *
 * All public methods are serialized by an internal mutex: one context,
 * one sequence (seq 0), FIFO execution. The Kotlin layer additionally
 * queues calls on a single-thread executor, so in practice the mutex
 * is only the last line of defence against JNI callers on stray threads.
 *
 * The implementation is hidden behind Impl and every llama.cpp call is
 * guarded by __has_include("llama.h") in the .cpp, so this header (and
 * the translation unit) also compile on platforms without llama.cpp
 * (e.g. iOS), where every operation simply reports llama_not_available.
 */
class LlamaEngine {
 public:
  LlamaEngine();
  ~LlamaEngine();

  LlamaEngine(const LlamaEngine&) = delete;
  LlamaEngine& operator=(const LlamaEngine&) = delete;
  LlamaEngine(LlamaEngine&&) = delete;
  LlamaEngine& operator=(LlamaEngine&&) = delete;

  /**
   * Load (or confirm) the model at `modelPath` with `threads` clamped to
   * [2, 4]. mmap without mlock, n_ctx=512, n_batch=256, flash-attention,
   * q8_0 KV cache. Loading the already-loaded path is a no-op (thread
   * count is updated in place); loading a different path unloads first.
   */
  bool load(const std::string& modelPath, std::int32_t threads, std::string& error);

  /**
   * Evaluate the Gemma 3 system-turn prefix for `systemPrompt` once and
   * keep it in the KV cache (see LlamaEngine.cpp for the exact format).
   * Requires a loaded model.
   */
  bool warmup(const std::string& systemPrompt, std::string& error,
              std::int32_t batchThreads = 0);

  /**
   * Run one greedy JSON inference. `maxTokens` is clamped to
   * [16, 96]. Never throws across the JNI boundary: failures are
   * reported as ok=false plus a diagnostic `error` code.
   */
  LlamaInferenceResult infer(
      const std::string& systemPrompt,
      const std::string& userPrompt,
      std::int32_t maxTokens,
      std::int64_t remainingMs = 12000,
      std::int32_t batchThreads = 0);

  /** Free the context and model and drop the cached prefix. */
  void unload();
  void cancelInference() { cancelRequested_.store(true); }

  LlamaModelStatus status() const;
  bool isLoaded() const;
  bool hasPrefixCache() const;

 private:
  std::atomic<bool> cancelRequested_{false};
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

} // namespace margelo::nitro::app::localassistantmodel
