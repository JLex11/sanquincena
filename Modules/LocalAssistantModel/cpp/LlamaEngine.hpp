#pragma once

#include <atomic>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

namespace margelo::nitro::app::localassistantmodel {

/**
 * Outcome of one embedding forward pass. Mirrors LocalEmbeddingResult (nitrogen).
 */
struct LlamaEmbeddingResult {
  bool ok = false;
  std::vector<float> vector;
  std::int32_t dimensions = 0;
  double durationMs = 0.0;
  // Empty when ok is true; short snake_case diagnostic code otherwise.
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
 * Thread-safe llama.cpp engine for compact GGUF embedding models.
 *
 * All public methods are serialized by an internal mutex: one context,
 * one sequence (seq 0), FIFO execution. When llama.h is absent (e.g. iOS),
 * every operation reports llama_not_available.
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
   * Load (or confirm) the GGUF embedding model at `modelPath` with `threads`
   * clamped to [2, 6]. Uses mmap without mlock and embeddings=true.
   */
  bool load(const std::string& modelPath, std::int32_t threads, std::string& error);

  /**
   * Verify the model is loaded (no-op once loaded; embedding models do not
   * maintain a KV system-prompt prefix).
   */
  bool warmup(const std::string& systemPrompt, std::string& error,
              std::int32_t batchThreads = 0);

  /**
   * Compute one L2-normalized embedding vector for `text`.
   * Never throws across the JNI boundary.
   */
  LlamaEmbeddingResult embed(
      const std::string& text,
      std::int64_t remainingMs = 4500,
      std::int32_t batchThreads = 0);

  /** Free the context and model. */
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
