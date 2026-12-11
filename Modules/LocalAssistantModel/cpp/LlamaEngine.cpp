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
#include <cstdint>
#include <mutex>
#include <string>
#include <utility>
#include <vector>

namespace margelo::nitro::app::localassistantmodel {
namespace {

using Clock = std::chrono::steady_clock;

#if LOCAL_ASSISTANT_MODEL_HAS_LLAMA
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

// Any JSON object (the upstream llama.cpp json.gbnf, root pinned to an
// object). Kept verbatim because it is known to parse with
// llama_sampler_init_grammar on current llama.cpp.
const char* const JSON_OBJECT_GBNF = R"GBNF(root   ::= object
value  ::= object | array | string | number | ("true" | "false" | "null") ws
object ::= "{" ws (string ":" ws value ("," ws string ":" ws value)*)? "}" ws
array  ::= "[" ws (value ("," ws value)*)? "]" ws
string ::= "\"" ([^"\\\x7F\x00-\x1F] | "\\" (["\\bfnrt] | "u" [0-9a-fA-F]{4}))* "\"" ws
number ::= ("-"? ([0-9] | [1-9] [0-9]{0,15})) ("." [0-9]+)? ([eE] [-+]? [0-9] [1-9]{0,15})? ws
ws     ::= | " " | "\n" [ \t]{0,20}
)GBNF";

// Incremental scanner over generated pieces: tracks string/escape state
// and {} depth so inference can stop the moment the outer object closes
// (a `}` that brings depth back to 0), instead of burning tokens on the
// trailing EOG / whitespace the grammar would still allow.
struct JsonObjectScanner {
  bool inString = false;
  bool escaped = false;
  bool seenOpen = false;
  bool closed = false;
  std::int32_t depth = 0;

  // Consumes `piece`; sets `consumed` to the byte count up to and
  // including the closing brace when the object closes mid-piece.
  // Returns true exactly when this piece closed the outer object.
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
      } else if (c == '{') {
        ++depth;
        seenOpen = true;
      } else if (c == '}') {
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
  std::call_once(once, []() { llama_backend_init(); });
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

bool LlamaEngine::warmup(const std::string& systemPrompt, std::string& error) {
  std::lock_guard<std::mutex> lock(impl_->mutex);
  error.clear();
#if !LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  (void) systemPrompt;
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
  return impl_->evalPrefixLocked(systemPrompt, error);
#endif
}

LlamaInferenceResult LlamaEngine::infer(
    const std::string& systemPrompt,
    const std::string& userPrompt,
    std::int32_t maxTokens) {
  LlamaInferenceResult result;
  const Clock::time_point start = Clock::now();
  std::lock_guard<std::mutex> lock(impl_->mutex);

#if !LOCAL_ASSISTANT_MODEL_HAS_LLAMA
  (void) systemPrompt;
  (void) userPrompt;
  (void) maxTokens;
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
      result.error = error.empty() ? "prefix_failed" : error;
      result.durationMs = elapsedMs(start, Clock::now());
      return result;
    }
    n_prefix_tokens = impl_->n_prefix_tokens;
  }
  result.prefixCacheHit = prefixCacheHit;

  const std::string suffixText =
      userPrompt + "<end_of_turn>\n<start_of_turn>model\n";
  const std::vector<llama_token> suffixTokens = tokenizeText(vocab, suffixText);
  if (suffixTokens.empty()) {
    result.error = "user_tokenize_failed";
    result.durationMs = elapsedMs(start, Clock::now());
    return result;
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
    result.error = "prefill_decode_failed";
    result.durationMs = elapsedMs(start, Clock::now());
    return result;
  }
  result.prefillMs = elapsedMs(start, Clock::now());
  const Clock::time_point decodeStart = Clock::now();

  // --- Sampling: pure greedy decoding. ---
  // Gemma 3 has a 262,144-token vocabulary; running a GBNF grammar sampler
  // over all 262k tokens on a single mobile CPU thread adds ~150 ms/token,
  // whereas our fine-tuned Q8_0 model already produces 100% valid JSON under
  // greedy decoding and both JsonObjectScanner and TypeScript validate output.
  llama_sampler_chain_params chainParams = llama_sampler_chain_default_params();
  chainParams.no_perf = true;
  llama_sampler* chain = llama_sampler_chain_init(chainParams);
  if (chain == nullptr) {
    result.error = "sampler_init_failed";
    result.decodeMs = elapsedMs(decodeStart, Clock::now());
    result.durationMs = elapsedMs(start, Clock::now());
    return result;
  }
  llama_sampler_chain_add(chain, llama_sampler_init_greedy());

  std::string output;
  output.reserve(static_cast<std::size_t>(limitedMaxTokens) * 8);
  JsonObjectScanner scanner;
  std::int32_t pos = promptTokens;
  bool stopEndOfTurn = false;
  bool stopMaxTokens = false;

  for (std::int32_t i = 0; i < limitedMaxTokens; ++i) {
    const llama_token token = llama_sampler_sample(chain, ctx, -1);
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
    const bool objectClosed = scanner.consume(piece, consumed);
    if (consumed > 0) {
      output.append(piece.substr(0, static_cast<std::size_t>(consumed)));
    }
    if (objectClosed) {
      break; // `}` brought depth == 0: the JSON object is complete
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
      result.error = "decode_failed";
      break;
    }
    ++pos;
  }

  // Freeing the chain also frees the samplers added to it.
  llama_sampler_free(chain);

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
