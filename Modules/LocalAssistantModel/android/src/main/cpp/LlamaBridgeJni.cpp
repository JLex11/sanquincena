// JNI bridge between LlamaNativeBridge (Kotlin) and LlamaEngine (C++).

#include <jni.h>

#include <mutex>
#include <string>
#include <vector>

#include "LlamaEngine.hpp"

namespace {

using margelo::nitro::app::localassistantmodel::LlamaEmbeddingResult;
using margelo::nitro::app::localassistantmodel::LlamaEngine;
using margelo::nitro::app::localassistantmodel::LlamaModelStatus;

LlamaEngine g_engine;
std::mutex g_engineMutex;
std::string g_lastError;

std::string jstringToString(JNIEnv* env, jstring value) {
  if (value == nullptr) return "";
  const char* chars = env->GetStringUTFChars(value, nullptr);
  if (chars == nullptr) {
    if (env->ExceptionCheck()) env->ExceptionClear();
    return "";
  }
  std::string result(chars);
  env->ReleaseStringUTFChars(value, chars);
  return result;
}

jstring stringToJstring(JNIEnv* env, const std::string& value) {
  jstring result = env->NewStringUTF(value.c_str());
  if (result == nullptr && env->ExceptionCheck()) env->ExceptionClear();
  return result;
}

jobject makeEmbedResult(
    JNIEnv* env,
    jclass clazz,
    bool ok,
    const std::vector<float>& vector,
    jint dimensions,
    double durationMs,
    const std::string& error) {
  const jmethodID factory = env->GetStaticMethodID(
      clazz,
      "fromNativeEmbed",
      "(Z[DIDLjava/lang/String;)"
      "Lcom/margelo/nitro/app/localassistantmodel/NativeEmbedResult;");
  if (factory == nullptr) {
    if (env->ExceptionCheck()) env->ExceptionClear();
    return nullptr;
  }
  jdoubleArray array = env->NewDoubleArray(static_cast<jsize>(vector.size()));
  if (array != nullptr && !vector.empty()) {
    std::vector<jdouble> doubles(vector.begin(), vector.end());
    env->SetDoubleArrayRegion(array, 0, static_cast<jsize>(doubles.size()), doubles.data());
  }
  jstring errorString = stringToJstring(env, error);
  jobject result = env->CallStaticObjectMethod(
      clazz,
      factory,
      ok ? JNI_TRUE : JNI_FALSE,
      array,
      dimensions,
      durationMs,
      errorString);
  if (array != nullptr) env->DeleteLocalRef(array);
  if (errorString != nullptr) env->DeleteLocalRef(errorString);
  if (result == nullptr && env->ExceptionCheck()) env->ExceptionClear();
  return result;
}

jobject makeEmbedResult(
    JNIEnv* env,
    jclass clazz,
    const LlamaEmbeddingResult& value) {
  return makeEmbedResult(
      env,
      clazz,
      value.ok,
      value.vector,
      static_cast<jint>(value.dimensions),
      value.durationMs,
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
    if (env->ExceptionCheck()) env->ExceptionClear();
    return nullptr;
  }
  jobject result = env->CallStaticObjectMethod(
      clazz,
      factory,
      value.loaded ? JNI_TRUE : JNI_FALSE,
      static_cast<jint>(value.activeThreads),
      static_cast<jint>(value.contextSize),
      value.prefixCached ? JNI_TRUE : JNI_FALSE);
  if (result == nullptr && env->ExceptionCheck()) env->ExceptionClear();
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
Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeEmbed(
    JNIEnv* env,
    jclass clazz,
    jstring text,
    jlong remainingMs,
    jint batchThreads) {
  std::lock_guard<std::mutex> lock(g_engineMutex);
  try {
    const LlamaEmbeddingResult result = g_engine.embed(
        jstringToString(env, text), remainingMs, batchThreads);
    g_lastError = result.error;
    jobject object = makeEmbedResult(env, clazz, result);
    if (object == nullptr) {
      object = makeEmbedResult(env, clazz, false, {}, 0, 0.0, "native_result_failed");
    }
    return object;
  } catch (const std::exception& e) {
    g_lastError = e.what();
    return makeEmbedResult(env, clazz, false, {}, 0, 0.0, e.what());
  } catch (...) {
    g_lastError = "native_embed_exception";
    return makeEmbedResult(env, clazz, false, {}, 0, 0.0, "native_embed_exception");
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
    return makeStatusResult(env, clazz, LlamaModelStatus());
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
