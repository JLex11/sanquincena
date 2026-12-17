#include "LlamaEngine.hpp"

#if defined(__has_include)
#  if __has_include("llama.h")
#    define LOCAL_ASSISTANT_MODEL_HAS_LLAMA 1
#    include "llama.h"
#  else
#    define LOCAL_ASSISTANT_MODEL_HAS_LLAMA 0
#  endif
#else
#  define LOCAL_ASSISTANT_MODEL_HAS_LLAMA 0
#endif

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>
#ifdef __ANDROID__
#include <android/log.h>
#endif
#ifdef SQ_ARM_DISPATCH
#include "ggml-feats.h"
#endif

namespace margelo::nitro::app::localassistantmodel {
namespace {

using Clock = std::chrono::steady_clock;

#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
struct EmbedDeadline {
  llama_context* ctx;
  Clock::time_point end;
  const std::atomic<bool>& cancelled;

  bool expired() const { return cancelled.load() || Clock::now() >= end; }
  std::string failure(const std::string& fallback) const {
    if (cancelled.load()) return "cancelled";
    return Clock::now() >= end ? "embed_timeout" : fallback;
  }

  EmbedDeadline(llama_context* context, Clock::time_point deadline,
                const std::atomic<bool>& cancel)
      : ctx(context), end(deadline), cancelled(cancel) {
    llama_set_abort_callback(ctx, [](void* data) {
      return static_cast<EmbedDeadline*>(data)->expired();
    }, this);
  }
  ~EmbedDeadline() { llama_set_abort_callback(ctx, nullptr, nullptr); }
};

constexpr std::int32_t kContextSize = 512;
#endif
constexpr std::int32_t kMinThreads = 2;
constexpr std::int32_t kMaxThreads = 6;

double elapsedMs(Clock::time_point start, Clock::time_point end) {
  return std::chrono::duration<double, std::milli>(end - start).count();
}

#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
template <typename Params>
auto applyMmapParams(Params& params, int)
    -> decltype(params.use_mmap = true, params.use_mlock = false, void()) {
  params.use_mmap = true;
  params.use_mlock = false;
}

template <typename Params>
auto applyMmapParams(Params& params, ...)
    -> decltype(params.load_mode, void()) {
  params.load_mode = decltype(params.load_mode)(1);
}

void ensureBackendInit() {
  static std::once_flag once;
  std::call_once(once, []() {
#ifdef __ANDROID__
    llama_log_set([](ggml_log_level level, const char* text, void*) {
      if (text == nullptr) return;
      if (level >= GGML_LOG_LEVEL_WARN) {
        __android_log_print(
            level >= GGML_LOG_LEVEL_ERROR ? ANDROID_LOG_ERROR : ANDROID_LOG_WARN,
            "LocalAssistantModel", "%s", text);
      }
    }, nullptr);
#endif
#ifdef SQ_ARM_DISPATCH
    const auto cpu = ggml_feats_get_arch64_runtime();
    const auto load = [](const char* library) {
      if (ggml_backend_load(library) == nullptr) return false;
      __android_log_print(ANDROID_LOG_INFO, "LocalAssistantModel", "CPU backend %s", library);
      return true;
    };
    if (!(cpu.has_dotprod && cpu.has_i8mm && load("libsq-i8mm.so")) &&
        !(cpu.has_dotprod && load("libsq-dotprod.so"))) {
      load("libggml-cpu.so");
    }
#endif
    llama_backend_init();
  });
}

std::vector<llama_token> tokenizeEmbeddingText(
    const llama_vocab* vocab,
    const std::string& text) {
  std::vector<llama_token> tokens(
      std::max<std::size_t>(text.size() + 32, 64));
  const std::int32_t n = llama_tokenize(
      vocab,
      text.data(),
      static_cast<std::int32_t>(text.size()),
      tokens.data(),
      static_cast<std::int32_t>(tokens.size()),
      /*add_special=*/true,
      /*parse_special=*/false);
  if (n < 0) {
    tokens.assign(static_cast<std::size_t>(-static_cast<std::int64_t>(n)), 0);
    const std::int32_t retry = llama_tokenize(
        vocab,
        text.data(),
        static_cast<std::int32_t>(text.size()),
        tokens.data(),
        static_cast<std::int32_t>(tokens.size()),
        /*add_special=*/true,
        /*parse_special=*/false);
    if (retry < 0) return {};
    tokens.resize(static_cast<std::size_t>(retry));
    return tokens;
  }
  tokens.resize(static_cast<std::size_t>(n));
  return tokens;
}
#endif

} // namespace

struct LlamaEngine::Impl {
  mutable std::mutex mutex;

#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  llama_model* model = nullptr;
  llama_context* ctx = nullptr;
  const llama_vocab* vocab = nullptr;
#else
  void* model = nullptr;
  void* ctx = nullptr;
  const void* vocab = nullptr;
#endif

  bool loaded = false;
  std::string modelPath;
  std::int32_t activeThreads = 0;
  std::int32_t contextSize = 0;

  void unloadLocked() {
#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
    if (ctx != nullptr) {
      llama_free(ctx);
      ctx = nullptr;
    }
    if (model != nullptr) {
      llama_model_free(model);
      model = nullptr;
    }
    vocab = nullptr;
#endif
    loaded = false;
    modelPath.clear();
    activeThreads = 0;
    contextSize = 0;
  }
};

LlamaEngine::LlamaEngine() : impl_(std::make_unique<Impl>()) {}

LlamaEngine::~LlamaEngine() {
  unload();
}

bool LlamaEngine::load(
    const std::string& modelPath,
    std::int32_t threads,
    std::string& error) {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  error.clear();
  if (modelPath.empty()) {
    error = "model_path_empty";
    return false;
  }
  threads = std::clamp(threads, kMinThreads, kMaxThreads);

#if !LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  (void) threads;
  error = "llama_not_available";
  return false;
#else
  if (impl_->loaded && impl_->ctx != nullptr && impl_->modelPath == modelPath) {
    if (impl_->activeThreads != threads) {
      llama_set_n_threads(impl_->ctx, threads, threads);
      impl_->activeThreads = threads;
    }
    return true;
  }
  if (impl_->loaded) {
    impl_->unloadLocked();
  }

  ensureBackendInit();

  llama_model_params params = llama_model_default_params();
  applyMmapParams(params, 0);
  params.n_gpu_layers = 0;

  llama_model* model = llama_model_load_from_file(modelPath.c_str(), params);
  if (model == nullptr) {
    error = "model_load_failed";
    return false;
  }

  llama_context_params ctx_params = llama_context_default_params();
  ctx_params.n_ctx = kContextSize;
  ctx_params.n_batch = kContextSize;
  ctx_params.n_ubatch = kContextSize;
  ctx_params.n_threads = threads;
  ctx_params.n_threads_batch = threads;
  ctx_params.embeddings = true;
  ctx_params.pooling_type = LLAMA_POOLING_TYPE_UNSPECIFIED;

  llama_context* ctx = llama_init_from_model(model, ctx_params);
  if (ctx == nullptr) {
    llama_model_free(model);
    error = "context_create_failed";
    return false;
  }

  impl_->model = model;
  impl_->ctx = ctx;
  impl_->vocab = llama_model_get_vocab(model);
  impl_->loaded = true;
  impl_->modelPath = modelPath;
  impl_->activeThreads = threads;
  impl_->contextSize = static_cast<std::int32_t>(llama_n_ctx(ctx));
  if (impl_->contextSize <= 0) {
    impl_->contextSize = kContextSize;
  }
  return true;
#endif
}

bool LlamaEngine::warmup(const std::string& /*systemPrompt*/, std::string& error,
                         std::int32_t batchThreads) {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  error.clear();
#if !LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  (void) batchThreads;
  error = "llama_not_available";
  return false;
#else
  if (!impl_->loaded || impl_->ctx == nullptr) {
    error = "model_not_loaded";
    return false;
  }
  const auto threads = impl_->activeThreads;
  llama_set_n_threads(impl_->ctx, threads,
                      batchThreads > 0 ? std::clamp(batchThreads, 1, kMaxThreads) : threads);
  return true;
#endif
}

LlamaEmbeddingResult LlamaEngine::embed(
    const std::string& text,
    std::int64_t remainingMs,
    std::int32_t batchThreads) {
  LlamaEmbeddingResult result;
  const auto startedAt = Clock::now();
  std::lock_guard<std::mutex> lock(impl_->mutex);
  cancelRequested_.store(false);

#if !LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  (void) text;
  (void) remainingMs;
  (void) batchThreads;
  result.error = "llama_not_available";
  result.durationMs = elapsedMs(startedAt, Clock::now());
  return result;
#else
  if (!impl_->loaded || impl_->ctx == nullptr || impl_->model == nullptr || impl_->vocab == nullptr) {
    result.error = "model_not_loaded";
    result.durationMs = elapsedMs(startedAt, Clock::now());
    return result;
  }
  if (text.empty()) {
    result.error = "empty_input";
    result.durationMs = elapsedMs(startedAt, Clock::now());
    return result;
  }

  const auto threads = impl_->activeThreads;
  const auto nBatchThreads =
      batchThreads > 0 ? std::clamp(batchThreads, 1, kMaxThreads) : threads;
  llama_set_n_threads(impl_->ctx, threads, nBatchThreads);

  std::vector<llama_token> tokens = tokenizeEmbeddingText(impl_->vocab, text);
  if (tokens.empty()) {
    result.error = "tokenize_failed";
    result.durationMs = elapsedMs(startedAt, Clock::now());
    return result;
  }

  const std::int32_t maxTokens = std::min<std::int32_t>(
      impl_->contextSize > 0 ? impl_->contextSize : kContextSize,
      static_cast<std::int32_t>(llama_n_ubatch(impl_->ctx)));
  if (static_cast<std::int32_t>(tokens.size()) > maxTokens) {
    tokens.resize(static_cast<std::size_t>(maxTokens));
  }

  if (auto* mem = llama_get_memory(impl_->ctx); mem != nullptr) {
    llama_memory_clear(mem, true);
  }

  const auto deadline = startedAt + std::chrono::milliseconds(std::max<std::int64_t>(500, remainingMs));
  EmbedDeadline guard(impl_->ctx, deadline, cancelRequested_);

  const std::int32_t nTokens = static_cast<std::int32_t>(tokens.size());
  llama_batch batch = llama_batch_init(nTokens, 0, 1);
  batch.n_tokens = nTokens;
  for (std::int32_t i = 0; i < nTokens; ++i) {
    batch.token[i] = tokens[static_cast<std::size_t>(i)];
    batch.pos[i] = i;
    batch.n_seq_id[i] = 1;
    batch.seq_id[i][0] = 0;
    batch.logits[i] = 1;
  }

  const bool encoderOnly =
      llama_model_has_encoder(impl_->model) && !llama_model_has_decoder(impl_->model);
  const int rc = encoderOnly
      ? llama_encode(impl_->ctx, batch)
      : llama_decode(impl_->ctx, batch);
  llama_batch_free(batch);

  if (rc != 0) {
    result.error = guard.failure("embed_eval_failed");
    result.durationMs = elapsedMs(startedAt, Clock::now());
    return result;
  }

  const std::int32_t nEmbd = llama_model_n_embd(impl_->model);
  if (nEmbd <= 0) {
    result.error = "invalid_embedding_dim";
    result.durationMs = elapsedMs(startedAt, Clock::now());
    return result;
  }

  const float* raw = llama_get_embeddings_seq(impl_->ctx, 0);
  if (raw == nullptr) {
    raw = llama_get_embeddings_ith(impl_->ctx, nTokens - 1);
  }
  if (raw == nullptr) {
    result.error = "embeddings_unavailable";
    result.durationMs = elapsedMs(startedAt, Clock::now());
    return result;
  }

  result.vector.assign(raw, raw + nEmbd);
  double sumSq = 0.0;
  for (float v : result.vector) {
    sumSq += static_cast<double>(v) * static_cast<double>(v);
  }
  const double norm = std::sqrt(sumSq);
  if (!std::isfinite(norm) || norm <= 1e-12) {
    result.vector.clear();
    result.error = "zero_norm_embedding";
    result.durationMs = elapsedMs(startedAt, Clock::now());
    return result;
  }
  const float invNorm = static_cast<float>(1.0 / norm);
  for (float& v : result.vector) {
    v *= invNorm;
  }

  result.ok = true;
  result.dimensions = nEmbd;
  result.durationMs = elapsedMs(startedAt, Clock::now());
  return result;
#endif
}

void LlamaEngine::unload() {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  impl_->unloadLocked();
}

LlamaModelStatus LlamaEngine::status() const {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  return LlamaModelStatus{
      .loaded = impl_->loaded,
      .activeThreads = impl_->activeThreads,
      .contextSize = impl_->contextSize,
      .prefixCached = false,
  };
}

bool LlamaEngine::isLoaded() const {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  return impl_->loaded;
}

bool LlamaEngine::hasPrefixCache() const {
  return false;
}

} // namespace margelo::nitro::app::localassistantmodel
