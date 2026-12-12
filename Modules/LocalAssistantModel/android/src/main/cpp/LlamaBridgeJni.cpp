// JNI bridge between LlamaNativeBridge (Kotlin) and LlamaEngine (C++).
//
// Except for the atomic cancellation signal, entries use g_engineMutex in this translation
// unit; LlamaEngine additionally serializes on its own internal mutex,
// so a stray caller thread can never race a load/unload against an
// in-flight decode. The Kotlin layer also queues engine work FIFO on a
// single-thread executor, making both mutexes uncontended in practice.
//
// Symbol names follow the standard Java_<package>_<class>_<method>
// convention for the @JvmStatic external functions declared on the
// Kotlin `object LlamaNativeBridge`. Result objects are built through
// the @JvmStatic factory methods on that same class (looked up on the
// jclass the VM hands to a static native), which keeps this file free
// of any fbjni/Nitro-core dependency: plain JNI + LlamaEngine only.

#include <jni.h>

#include <mutex>
#include <string>

#include "LlamaEngine.hpp"

namespace {

using margelo::nitro::app::localassistantmodel::LlamaEngine;
using margelo::nitro::app::localassistantmodel::LlamaInferenceResult;
using margelo::nitro::app::localassistantmodel::LlamaModelStatus;

LlamaEngine g_engine;
std::mutex g_engineMutex;
std::string g_lastError;

std::string jstringToString(JNIEnv* env, jstring value) {
  if (value == nullptr) {
    return "";
  }
  const char* chars = env->GetStringUTFChars(value, nullptr);
  if (chars == nullptr) {
    if (env->ExceptionCheck()) {
      env->ExceptionClear();
    }
    return "";
  }
  std::string result(chars);
  env->ReleaseStringUTFChars(value, chars);
  return result;
}

jstring stringToJstring(JNIEnv* env, const std::string& value) {
  jstring result = env->NewStringUTF(value.c_str());
  if (result == nullptr && env->ExceptionCheck()) {
    env->ExceptionClear();
  }
  return result;
}

jobject makeInferResult(
    JNIEnv* env,
    jclass clazz,
    bool ok,
    const std::string& json,
    double durationMs,
    double prefillMs,
    double decodeMs,
    jint tokensGenerated,
    bool prefixCacheHit,
    const std::string& error) {
  const jmethodID factory = env->GetStaticMethodID(
      clazz,
      "fromNativeInfer",
      "(ZLjava/lang/String;DDDIZLjava/lang/String;)"
      "Lcom/margelo/nitro/app/localassistantmodel/NativeInferResult;");
  if (factory == nullptr) {
    if (env->ExceptionCheck()) {
      env->ExceptionClear();
    }
    return nullptr;
  }
  jstring jsonString = stringToJstring(env, json);
  jstring errorString = stringToJstring(env, error);
  jobject result = env->CallStaticObjectMethod(
      clazz,
      factory,
      ok ? JNI_TRUE : JNI_FALSE,
      jsonString,
      durationMs,
      prefillMs,
      decodeMs,
      tokensGenerated,
      prefixCacheHit ? JNI_TRUE : JNI_FALSE,
      errorString);
  if (jsonString != nullptr) {
    env->DeleteLocalRef(jsonString);
  }
  if (errorString != nullptr) {
    env->DeleteLocalRef(errorString);
  }
  if (result == nullptr && env->ExceptionCheck()) {
    env->ExceptionClear();
  }
  return result;
}

jobject makeInferResult(
    JNIEnv* env,
    jclass clazz,
    const LlamaInferenceResult& value) {
  return makeInferResult(
      env,
      clazz,
      value.ok,
      value.json,
      value.durationMs,
      value.prefillMs,
      value.decodeMs,
      static_cast<jint>(value.tokensGenerated),
      value.prefixCacheHit,
      value.error);
}

jobject makeStatusResult(
    JNIEnv* env,
    jclass clazz,
    const LlamaModelStatus& value) {
  const jmethodID factory = env->GetStaticMethodID(
      clazz,
      "fromNativeStatus",
      "(ZIIZ)Lcom/margelo/nitro/app/localassistantmodel/NativeModelStatus;");
  if (factory == nullptr) {
    if (env->ExceptionCheck()) {
      env->ExceptionClear();
    }
    return nullptr;
  }
  jobject result = env->CallStaticObjectMethod(
      clazz,
      factory,
      value.loaded ? JNI_TRUE : JNI_FALSE,
      static_cast<jint>(value.activeThreads),
      static_cast<jint>(value.contextSize),
      value.prefixCached ? JNI_TRUE : JNI_FALSE);
  if (result == nullptr && env->ExceptionCheck()) {
    env->ExceptionClear();
  }
  return result;
}

} // namespace

extern "C" {

JNIEXPORT void JNICALL
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeCancelInference(
    JNIEnv*, jclass) {
  g_engine.cancelInference();
}

JNIEXPORT jboolean JNICALL
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeLoad(
    JNIEnv* env,
    jclass /*clazz*/,
    jstring modelPath,
    jint threads) {
  std::lock_guard<std::mutex> lock(g_engineMutex);
  try {
    std::string error;
    const bool ok = g_engine.load(
        jstringToString(env, modelPath), static_cast<int>(threads), error);
    g_lastError = error;
    return ok ? JNI_TRUE : JNI_FALSE;
  } catch (const std::exception& e) {
    g_lastError = e.what();
    return JNI_FALSE;
  } catch (...) {
    g_lastError = "native_load_exception";
    return JNI_FALSE;
  }
}

JNIEXPORT jboolean JNICALL
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeWarmup(
    JNIEnv* env,
    jclass /*clazz*/,
    jstring systemPrompt,
    jint batchThreads) {
  std::lock_guard<std::mutex> lock(g_engineMutex);
  try {
    std::string error;
    const bool ok =
        g_engine.warmup(jstringToString(env, systemPrompt), error, batchThreads);
    g_lastError = error;
    return ok ? JNI_TRUE : JNI_FALSE;
  } catch (const std::exception& e) {
    g_lastError = e.what();
    return JNI_FALSE;
  } catch (...) {
    g_lastError = "native_warmup_exception";
    return JNI_FALSE;
  }
}

JNIEXPORT jobject JNICALL
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeInfer(
    JNIEnv* env,
    jclass clazz,
    jstring systemPrompt,
    jstring userPrompt,
    jint maxTokens,
    jlong remainingMs,
    jint batchThreads) {
  std::lock_guard<std::mutex> lock(g_engineMutex);
  try {
    const LlamaInferenceResult result = g_engine.infer(
        jstringToString(env, systemPrompt),
        jstringToString(env, userPrompt),
        static_cast<int>(maxTokens), remainingMs, batchThreads);
    g_lastError = result.error;
    jobject object = makeInferResult(env, clazz, result);
    if (object == nullptr) {
      // Factory lookup failed: fall back to a minimal failure result so
      // Kotlin never receives null for its non-null return type.
      object = makeInferResult(
          env, clazz, false, "", 0.0, 0.0, 0.0, 0, false, "native_result_failed");
    }
    return object;
  } catch (const std::exception& e) {
    g_lastError = e.what();
    return makeInferResult(
        env, clazz, false, "", 0.0, 0.0, 0.0, 0, false, e.what());
  } catch (...) {
    g_lastError = "native_infer_exception";
    return makeInferResult(
        env, clazz, false, "", 0.0, 0.0, 0.0, 0, false, "native_infer_exception");
  }
}

JNIEXPORT void JNICALL
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeUnload(
    JNIEnv* /*env*/,
    jclass /*clazz*/) {
  std::lock_guard<std::mutex> lock(g_engineMutex);
  try {
    g_engine.unload();
    g_lastError.clear();
  } catch (...) {
    g_lastError = "native_unload_exception";
  }
}

JNIEXPORT jobject JNICALL
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeGetStatus(
    JNIEnv* env,
    jclass clazz) {
  std::lock_guard<std::mutex> lock(g_engineMutex);
  try {
    return makeStatusResult(env, clazz, g_engine.status());
  } catch (...) {
    g_lastError = "native_status_exception";
    return makeStatusResult(
        env, clazz, LlamaModelStatus());
  }
}

JNIEXPORT jstring JNICALL
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeLastError(
    JNIEnv* env,
    jclass /*clazz*/) {
  std::lock_guard<std::mutex> lock(g_engineMutex);
  try {
    return stringToJstring(env, g_lastError);
  } catch (...) {
    return stringToJstring(env, "");
  }
}

} // extern "C"
