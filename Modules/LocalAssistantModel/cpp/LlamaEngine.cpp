#include "LlamaEngine.hpp"
#include "V31Grammar.hpp"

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
#include <utility>
#include <vector>
#ifdef SQ_ARM_DISPATCH
#include <android/log.h>
#include "ggml-feats.h"
#endif

namespace margelo::nitro::app::localassistantmodel {
namespace {

using Clock = std::chrono::steady_clock;

#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
// llama.cpp keeps the callback pointer on the context across calls.
struct DecodeDeadline {
  llama_context* ctx;
  Clock::time_point end;
  const std::atomic<bool>& cancelled;

  bool expired() const { return cancelled.load() || Clock::now() >= end; }
  std::string failure(const std::string& fallback) const {
    if (cancelled.load()) return "cancelled";
    return Clock::now() >= end ? "inference_timeout" : fallback;
  }

  DecodeDeadline(llama_context* context, Clock::time_point deadline,
                 const std::atomic<bool>& cancel)
      : ctx(context), end(deadline), cancelled(cancel) {
    llama_set_abort_callback(ctx, [](void* data) {
      return static_cast<DecodeDeadline*>(data)->expired();
    }, this);
  }
  ~DecodeDeadline() { llama_set_abort_callback(ctx, nullptr, nullptr); }
};

constexpr std::int32_t kContextSize = 512;
constexpr std::int32_t kBatchSize = 256;
constexpr std::int32_t kMinMaxTokens = 16;
constexpr std::int32_t kMaxMaxTokens = 96;
#endif
constexpr std::int32_t kMinThreads = 2;
constexpr std::int32_t kMaxThreads = 4;

double elapsedMs(Clock::time_point start, Clock::time_point end) {
  return std::chrono::duration<double, std::milli>(end - start).count();
}

#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
std::string trimCopy(const std::string& text) {
  const std::size_t first = text.find_first_not_of(" \t\r\n");
  if (first == std::string::npos) {
    return "";
  }
  const std::size_t last = text.find_last_not_of(" \t\r\n");
  return text.substr(first, last - first + 1);
}


// Incremental scanner over generated pieces: tracks string/escape state
// and both container types. TypeScript validates the complete JSON, including
// the expected root type for the model version.
struct JsonContainerScanner {
  bool inString = false;
  bool escaped = false;
  bool seenOpen = false;
  bool closed = false;
  std::int32_t depth = 0;

  // Consumes `piece`; sets `consumed` to the byte count up to and
  // including the last delimiter when the root closes mid-piece.
  bool consume(const std::string& piece, std::int32_t& consumed) {
    consumed = static_cast<std::int32_t>(piece.size());
    if (closed) {
      return true;
    }
    for (std::size_t i = 0; i < piece.size(); ++i) {
      const char c = piece[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (c == '\\') {
          escaped = true;
        } else if (c == '"') {
          inString = false;
        }
        continue;
      }
      if (c == '"') {
        inString = true;
      } else if (c == '{' || c == '[') {
        ++depth;
        seenOpen = true;
      } else if (c == '}' || c == ']') {
        if (depth > 0) {
          --depth;
        }
        if (seenOpen && depth == 0) {
          closed = true;
          consumed = static_cast<std::int32_t>(i + 1);
          return true;
        }
      }
    }
    return false;
  }
};
#endif // LOCAL_ASSISTANT_MODEL_HAS_LLAMA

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

  // KV prefix cache: tokens [0, n_prefix_tokens) of cachedSystemPrompt's
  // Gemma 3 system turn are already evaluated in seq 0 of the context.
  std::string cachedSystemPrompt;
  std::int32_t n_prefix_tokens = 0;
  bool prefixCached = false;

  // Callers must hold `mutex`.
  void unloadLocked();
#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  bool evalPrefixLocked(const std::string& systemPrompt, std::string& error);
#endif
};

#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
namespace {

// llama_model_params: use_mmap/use_mlock on older headers, the
// LLAMA_LOAD_MODE_MMAP enumeration (value 1) on newer ones. The overload
// is resolved by SFINAE on whichever field the fetched header provides,
// so the behaviour is identical: mmap=true, mlock=false.
template <typename Params>
auto applyMmapParams(Params& params, int)
    -> decltype(params.use_mmap = true, params.use_mlock = false, void()) {
  params.use_mmap = true;
  params.use_mlock = false;
}

template <typename Params>
auto applyMmapParams(Params& params, ...)
    -> decltype(params.load_mode, void()) {
  // LLAMA_LOAD_MODE_MMAP, spelled through decltype so older headers that
  // lack the enum still parse this (discarded) overload.
  params.load_mode = decltype(params.load_mode)(1);
}

void ensureBackendInit() {
  static std::once_flag once;
  std::call_once(once, []() {
#ifdef SQ_ARM_DISPATCH
    // Probe HWCAP before dlopen: even a library initializer may use its ISA.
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

// llama_tokenize with add_special=false always: <bos>/<start_of_turn>/
// <end_of_turn> are part of the prompt strings and are parsed as
// special tokens (parse_special=true) instead of being added twice.
std::vector<llama_token> tokenizeText(
    const llama_vocab* vocab,
    const std::string& text) {
  std::vector<llama_token> tokens(
      std::max<std::size_t>(text.size() + 64, 64));
  const std::int32_t n = llama_tokenize(
      vocab,
      text.data(),
      static_cast<std::int32_t>(text.size()),
      tokens.data(),
      static_cast<std::int32_t>(tokens.size()),
      /*add_special=*/false,
      /*parse_special=*/true);
  if (n < 0) {
    // Tokenizer reports the required capacity as a negative count.
    tokens.assign(static_cast<std::size_t>(-static_cast<std::int64_t>(n)), 0);
    const std::int32_t retry = llama_tokenize(
        vocab,
        text.data(),
        static_cast<std::int32_t>(text.size()),
        tokens.data(),
        static_cast<std::int32_t>(tokens.size()),
        /*add_special=*/false,
        /*parse_special=*/true);
    if (retry < 0) {
      return {};
    }
    tokens.resize(static_cast<std::size_t>(retry));
    return tokens;
  }
  tokens.resize(static_cast<std::size_t>(n));
  return tokens;
}

std::string tokenToPiece(const llama_vocab* vocab, llama_token token) {
  char buffer[256];
  const std::int32_t n = llama_token_to_piece(
      vocab, token, buffer, static_cast<std::int32_t>(sizeof(buffer)),
      /*lstrip=*/0, /*special=*/true);
  if (n <= 0) {
    return "";
  }
  return std::string(buffer, static_cast<std::size_t>(n));
}

// Most tokens are already legal. Check the greedy winner alone so the common
// path never decodes all 65,536 vocabulary pieces through the grammar.
llama_token constrainedToken(llama_sampler* grammar, const llama_vocab* vocab,
                             const float* logits, int size, llama_token best,
                             const std::string& output) {
  llama_token_data winner{best, logits[best], 0};
  llama_token_data_array single{&winner, 1, -1, true};
  llama_sampler_apply(grammar, &single);
  if (std::isfinite(winner.logit)) return best;

  // A forced change to an amount, a date or transaction code could turn an
  // invalid suggestion into a plausible but wrong one. Only repair query
  // labels or delimiters, and fail closed when the model has no close match.
  const auto safe = [&](llama_token id) {
    if (llama_vocab_is_eog(vocab, id)) return false;
    const auto piece = tokenToPiece(vocab, id);
    if (piece.empty() || piece.find_first_of("0123456789") != std::string::npos) return false;
    return output.starts_with("[9,") || piece.find_first_not_of("[],\" \t\r\n") == std::string::npos;
  };
  if (!safe(best)) return LLAMA_TOKEN_NULL;
  std::vector<llama_token_data> ranked;
  ranked.reserve(size);
  for (int i = 0; i < size; ++i) {
    if (std::isfinite(logits[i])) ranked.push_back({i, logits[i], 0});
  }
  const auto count = std::min<std::size_t>(32, ranked.size());
  std::partial_sort(ranked.begin(), ranked.begin() + count, ranked.end(),
                    [](const auto& a, const auto& b) {
                      return a.logit == b.logit ? a.id < b.id : a.logit > b.logit;
                    });
  llama_token_data_array options{ranked.data(), count, -1, true};
  llama_sampler_apply(grammar, &options);
  for (std::size_t i = 0; i < options.size; ++i) {
    const auto& candidate = options.data[i];
    if (std::isfinite(candidate.logit) && safe(candidate.id)) return candidate.id;
  }
  return LLAMA_TOKEN_NULL;
}

#if defined(__clang__)
#  pragma clang diagnostic push
#  pragma clang diagnostic ignored "-Wdeprecated-declarations"
#elif defined(__GNUC__)
#  pragma GCC diagnostic push
#  pragma GCC diagnostic ignored "-Wdeprecated-declarations"
#endif
// Decodes `nTokens` at explicit positions starting at `startPos`, in
// chunks of at most n_batch=256. Logits are only requested for the very
// last token of the whole range (the entry point for sampling).
// llama_batch_init/llama_decode are the portable spelling across the
// llama.cpp versions this module fetches (deprecated upstream in favour
// of the batch_ext API, but still exported by the `llama` target).
bool decodeTokens(
    llama_context* ctx,
    const llama_token* tokens,
    std::int32_t nTokens,
    std::int32_t startPos) {
  std::int32_t offset = 0;
  while (offset < nTokens) {
    const std::int32_t cur =
        std::min(kBatchSize, nTokens - offset);
    llama_batch batch = llama_batch_init(cur, /*embd=*/0, /*n_seq_max=*/1);
    if (batch.token == nullptr) {
      return false;
    }
    for (std::int32_t i = 0; i < cur; ++i) {
      const std::int32_t index = offset + i;
      batch.token[i] = tokens[index];
      batch.pos[i] = startPos + index;
      batch.n_seq_id[i] = 1;
      batch.seq_id[i][0] = 0;
      batch.logits[i] = (index == nTokens - 1) ? 1 : 0;
    }
    batch.n_tokens = cur;
    const std::int32_t rc = llama_decode(ctx, batch);
    llama_batch_free(batch);
    if (rc != 0) {
      return false;
    }
    offset += cur;
  }
  return true;
}
#if defined(__clang__)
#  pragma clang diagnostic pop
#elif defined(__GNUC__)
#  pragma GCC diagnostic pop
#endif

} // namespace

void LlamaEngine::Impl::unloadLocked() {
#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  if (ctx != nullptr) {
    llama_free(ctx);
    ctx = nullptr;
  }
  if (model != nullptr) {
    llama_model_free(model);
    model = nullptr;
  }
#endif
  vocab = nullptr;
  loaded = false;
  modelPath.clear();
  activeThreads = 0;
  contextSize = 0;
  cachedSystemPrompt.clear();
  n_prefix_tokens = 0;
  prefixCached = false;
}

bool LlamaEngine::Impl::evalPrefixLocked(
    const std::string& systemPrompt,
    std::string& error) {
  llama_context* ctx = this->ctx;
  const llama_vocab* vocab = this->vocab;
  if (ctx == nullptr || vocab == nullptr) {
    error = "model_not_loaded";
    return false;
  }
  // Gemma 3 system turn. The matching suffix evaluated by infer() is
  // `{userPrompt}<end_of_turn>\n<start_of_turn>model\n`, so the full
  // prompt reads <bos><start_of_turn>user\n{system}\n\n{user}<end_of_turn>...
  const std::string prefixText =
      "<bos><start_of_turn>user\n" + systemPrompt + "\n\n";
  const std::vector<llama_token> tokens = tokenizeText(vocab, prefixText);
  if (tokens.empty()) {
    error = "prefix_tokenize_failed";
    return false;
  }
  if (static_cast<std::int32_t>(tokens.size()) > kContextSize - kMinMaxTokens) {
    error = "prefix_too_long";
    return false;
  }
  // Any previously evaluated sequence (prefix+suffix+generation of a
  // past call) is dropped before the prefix is rebuilt at position 0.
  llama_memory_clear(llama_get_memory(ctx), true);
  if (!decodeTokens(
          ctx, tokens.data(), static_cast<std::int32_t>(tokens.size()), 0)) {
    cachedSystemPrompt.clear();
    n_prefix_tokens = 0;
    prefixCached = false;
    error = "prefix_decode_failed";
    return false;
  }
  cachedSystemPrompt = systemPrompt;
  n_prefix_tokens = static_cast<std::int32_t>(tokens.size());
  prefixCached = true;
  return true;
}
#else
void LlamaEngine::Impl::unloadLocked() {
  vocab = nullptr;
  model = nullptr;
  ctx = nullptr;
  loaded = false;
  modelPath.clear();
  activeThreads = 0;
  contextSize = 0;
  cachedSystemPrompt.clear();
  n_prefix_tokens = 0;
  prefixCached = false;
}
#endif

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
  applyMmapParams(params, 0); // use_mmap=true, use_mlock=false (or LLAMA_LOAD_MODE_MMAP)
  params.n_gpu_layers = 0; // CPU-only on Android

  llama_model* model = llama_model_load_from_file(modelPath.c_str(), params);
  if (model == nullptr) {
    error = "model_load_failed";
    return false;
  }

  llama_context_params ctx_params = llama_context_default_params();
  ctx_params.n_ctx = 512;
  ctx_params.n_batch = 256;
  ctx_params.n_ubatch = 256;
  ctx_params.n_threads = threads;
  ctx_params.n_threads_batch = threads;
  ctx_params.embeddings = false;
  ctx_params.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_ENABLED;
  ctx_params.type_k = GGML_TYPE_Q8_0;
  ctx_params.type_v = GGML_TYPE_Q8_0;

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
  impl_->cachedSystemPrompt.clear();
  impl_->n_prefix_tokens = 0;
  impl_->prefixCached = false;
  return true;
#endif
}

bool LlamaEngine::warmup(const std::string& systemPrompt, std::string& error,
                         std::int32_t batchThreads) {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  error.clear();
#if !LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  (void) systemPrompt;
  (void) batchThreads;
  error = "llama_not_available";
  return false;
#else
  if (!impl_->loaded || impl_->ctx == nullptr) {
    error = "model_not_loaded";
    return false;
  }
  if (impl_->prefixCached && impl_->cachedSystemPrompt == systemPrompt) {
    return true;
  }
  const auto threads = impl_->activeThreads;
  llama_set_n_threads(impl_->ctx, threads,
                      batchThreads > 0 ? std::clamp(batchThreads, 1, 6) : threads);
  return impl_->evalPrefixLocked(systemPrompt, error);
#endif
}

LlamaInferenceResult LlamaEngine::infer(
    const std::string& systemPrompt,
    const std::string& userPrompt,
    std::int32_t maxTokens,
    std::int64_t remainingMs,
    std::int32_t batchThreads) {
  LlamaInferenceResult result;
  const Clock::time_point start = Clock::now();
  std::lock_guard<std::mutex> lock(impl_->mutex);

#if !LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  (void) systemPrompt;
  (void) userPrompt;
  (void) maxTokens;
  (void) remainingMs;
  (void) batchThreads;
  result.error = "llama_not_available";
  result.durationMs = elapsedMs(start, Clock::now());
  return result;
#else
  if (!impl_->loaded || impl_->ctx == nullptr || impl_->vocab == nullptr) {
    result.error = "model_not_loaded";
    result.durationMs = elapsedMs(start, Clock::now());
    return result;
  }

  const std::int32_t limitedMaxTokens =
      std::clamp(maxTokens, kMinMaxTokens, kMaxMaxTokens);
  llama_context* ctx = impl_->ctx;
  const llama_vocab* vocab = impl_->vocab;
  cancelRequested_.store(false);
  DecodeDeadline deadline(ctx, start + std::chrono::milliseconds(remainingMs), cancelRequested_);
  const auto threads = impl_->activeThreads;
  llama_set_n_threads(ctx, threads, batchThreads > 0 ? std::clamp(batchThreads, 1, 6) : threads);

  // --- Prefill: reuse the cached system prefix when it matches. ---
  bool prefixCacheHit = false;
  std::int32_t n_prefix_tokens = impl_->n_prefix_tokens;
  if (impl_->prefixCached && impl_->cachedSystemPrompt == systemPrompt &&
      n_prefix_tokens > 0) {
    // Keep [0, n_prefix_tokens) in the KV cache, drop everything the
    // previous call left behind (its suffix and generated tokens).
    prefixCacheHit =
        llama_memory_seq_rm(llama_get_memory(ctx), 0, n_prefix_tokens, -1);
  }
  if (!prefixCacheHit) {
    std::string error;
    if (!impl_->evalPrefixLocked(systemPrompt, error)) {
      result.error = deadline.failure(error.empty() ? "prefix_failed" : error);
      result.durationMs = elapsedMs(start, Clock::now());
      return result;
    }
    n_prefix_tokens = impl_->n_prefix_tokens;
  }
  result.prefixCacheHit = prefixCacheHit;

  const std::string suffixText =
      userPrompt + "<end_of_turn>\n<start_of_turn>model\n";
  std::vector<llama_token> suffixTokens = tokenizeText(vocab, suffixText);
  if (suffixTokens.empty()) {
    result.error = "user_tokenize_failed";
    result.durationMs = elapsedMs(start, Clock::now());
    return result;
  }
  // Preserve the receipt header, merchant and final totals including the turn marker.
  const auto budget = impl_->contextSize - n_prefix_tokens - limitedMaxTokens;
  if (userPrompt.starts_with("[RECEIPT]") && budget >= 96 &&
      suffixTokens.size() > static_cast<std::size_t>(budget)) {
    const auto separator = tokenizeText(vocab, "\n...\n");
    const auto head = budget / 3;
    const auto tail = budget - head - static_cast<int>(separator.size());
    if (tail > 0) {
      suffixTokens.erase(suffixTokens.begin() + head, suffixTokens.end() - tail);
      suffixTokens.insert(suffixTokens.begin() + head, separator.begin(), separator.end());
    }
  }
  const std::int32_t promptTokens =
      n_prefix_tokens + static_cast<std::int32_t>(suffixTokens.size());
  if (promptTokens > impl_->contextSize) {
    result.error = "prompt_too_long";
    result.durationMs = elapsedMs(start, Clock::now());
    return result;
  }
  if (!decodeTokens(
          ctx,
          suffixTokens.data(),
          static_cast<std::int32_t>(suffixTokens.size()),
          n_prefix_tokens)) {
    result.error = deadline.failure("prefill_decode_failed");
    result.durationMs = elapsedMs(start, Clock::now());
    return result;
  }
  result.prefillMs = elapsedMs(start, Clock::now());
  const Clock::time_point decodeStart = Clock::now();

  // Samplers carry the current parse stack. Never reuse it with a cached KV prefix.
  std::unique_ptr<llama_sampler, decltype(&llama_sampler_free)> grammar(nullptr, llama_sampler_free);
  if (systemPrompt.starts_with("SanQuincena v3.1 ")) {
    const auto end = userPrompt.find("] ");
    const char* rules = userPrompt.starts_with("[") && end != std::string::npos
        ? v31Grammar(std::string_view(userPrompt).substr(1, end - 1)) : nullptr;
    if (rules) grammar.reset(llama_sampler_init_grammar(vocab, rules, "root"));
    if (!grammar) {
      result.error = "grammar_init_failed";
      result.durationMs = elapsedMs(start, Clock::now());
      return result;
    }
  }
  const auto vocabSize = llama_vocab_n_tokens(vocab);

  std::string output;
  output.reserve(static_cast<std::size_t>(limitedMaxTokens) * 8);
  JsonContainerScanner scanner;
  std::int32_t pos = promptTokens;
  bool stopEndOfTurn = false;
  bool stopMaxTokens = false;

  for (std::int32_t i = 0; i < limitedMaxTokens; ++i) {
    if (deadline.expired()) {
      result.error = cancelRequested_.load() ? "cancelled" : "inference_timeout";
      break;
    }
    const float* logits = llama_get_logits_ith(ctx, -1);
    if (logits == nullptr || vocabSize <= 0) {
      result.error = "missing_logits";
      break;
    }
    auto token = static_cast<llama_token>(
        std::max_element(logits, logits + vocabSize) - logits);
    if (grammar) {
      token = constrainedToken(grammar.get(), vocab, logits, vocabSize, token, output);
      if (token == LLAMA_TOKEN_NULL) {
        result.error = "grammar_rejected";
        break;
      }
      llama_sampler_accept(grammar.get(), token);
    }
    if (token < 0 || llama_vocab_is_eog(vocab, token)) {
      break; // EOG: <eos>/<end_of_turn> as far as the vocab is concerned
    }
    ++result.tokensGenerated;

    const std::string piece = tokenToPiece(vocab, token);
    const std::size_t endOfTurnPos = piece.find("<end_of_turn>");
    if (endOfTurnPos != std::string::npos) {
      output.append(piece.substr(0, endOfTurnPos));
      stopEndOfTurn = true;
      break;
    }

    std::int32_t consumed = 0;
    const bool closed = scanner.consume(piece, consumed);
    if (consumed > 0) {
      output.append(piece.substr(0, static_cast<std::size_t>(consumed)));
    }
    if (closed) {
      break;
    }
    if (i + 1 >= limitedMaxTokens) {
      stopMaxTokens = true;
      break;
    }
    if (pos >= impl_->contextSize) {
      result.error = "context_exceeded";
      break;
    }
    if (!decodeTokens(ctx, &token, 1, pos)) {
      result.error = deadline.failure("decode_failed");
      break;
    }
    ++pos;
  }

  result.decodeMs = elapsedMs(decodeStart, Clock::now());
  result.durationMs = elapsedMs(start, Clock::now());
  result.json = trimCopy(output);
  if (result.error.empty() && scanner.closed && scanner.depth == 0) {
    result.ok = true;
  } else {
    result.ok = false;
    if (result.error.empty()) {
      result.error = stopEndOfTurn
          ? "incomplete_json_end_of_turn"
          : (stopMaxTokens ? "max_tokens_exceeded" : "incomplete_json");
    }
  }
  return result;
#endif
}

void LlamaEngine::unload() {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  impl_->unloadLocked();
}

LlamaModelStatus LlamaEngine::status() const {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  LlamaModelStatus status;
  status.loaded = impl_->loaded;
  status.activeThreads = impl_->loaded ? impl_->activeThreads : 0;
  status.contextSize = impl_->loaded ? impl_->contextSize : 0;
  status.prefixCached = impl_->loaded && impl_->prefixCached;
  return status;
}

bool LlamaEngine::isLoaded() const {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  return impl_->loaded;
}

bool LlamaEngine::hasPrefixCache() const {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  return impl_->loaded && impl_->prefixCached;
}

} // namespace margelo::nitro::app::localassistantmodel
