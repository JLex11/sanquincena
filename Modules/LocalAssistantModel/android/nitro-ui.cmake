# LocalAssistantModel: llama.cpp (CPU-only, static) for Android.
#
# Included by .nitro/android/modules.cmake after the LocalAssistantModel
# target and its sources (cpp/*.cpp + android/src/main/cpp/*.cpp) are
# declared. FetchContent downloads ggml-org/llama.cpp once at configure
# time; every backend except the portable CPU one is disabled so the
# 270M GGUF runs from mmap with 2-4 ggml threads and no OpenMP/GPU libs.

include(FetchContent)

set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

set(LLAMA_BUILD_COMMON OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(LLAMA_CURL OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_CUDA OFF CACHE BOOL "" FORCE)
set(GGML_VULKAN OFF CACHE BOOL "" FORCE)
set(GGML_METAL OFF CACHE BOOL "" FORCE)
# Cross-compiling for Android must never pass -march=native (host flags)
# to the NDK clang; target ARMv8.2-A + dotprod + fp16 on arm64-v8a so both
# modern mid/low-range (Helio G99 / SD680+) and flagship phones run hardware
# dot-product and FP16 SIMD kernels instead of 2013 scalar armv8-a.
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
if(ANDROID AND ANDROID_ABI STREQUAL "arm64-v8a")
  set(GGML_CPU_ARM_ARCH "armv8.2-a+dotprod+fp16" CACHE STRING "" FORCE)
endif()

if(NOT TARGET llama)
  FetchContent_Declare(
    llama_cpp
    GIT_REPOSITORY https://github.com/ggml-org/llama.cpp.git
    GIT_TAG cbd157412
    GIT_SHALLOW TRUE
  )
  FetchContent_MakeAvailable(llama_cpp)
endif()

if(TARGET LocalAssistantModel AND TARGET llama)
  # `llama` already propagates ggml and its public include dirs; link
  # `ggml` explicitly as required and pull in the Android log lib that
  # ggml's Android backend writes to.
  target_link_libraries(LocalAssistantModel llama ggml)
  if(ANDROID)
    target_link_libraries(LocalAssistantModel android log)
  endif()
  # -O3 only for Release builds of our bridge/engine code (ggml/llama
  # already apply their own Release optimisation flags internally).
  target_compile_options(LocalAssistantModel PRIVATE
    $<$<OR:$<CONFIG:Release>,$<CONFIG:RelWithDebInfo>>:-O3>
  )
  # LocalAssistantModel is linked statically into NitroUIRuntime; force the
  # linker to pull LlamaBridgeJni.o out of libLocalAssistantModel.a and keep
  # every JNI entry point exported even with --gc-sections.
  if(TARGET NitroUIRuntime)
    target_link_options(NitroUIRuntime PRIVATE
      "-Wl,--undefined=Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeLoad"
      "-Wl,--undefined=Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeWarmup"
      "-Wl,--undefined=Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeInfer"
      "-Wl,--undefined=Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeUnload"
      "-Wl,--undefined=Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeGetStatus"
      "-Wl,--undefined=Java_com_margelo_nitro_app_localassistantmodel_LlamaNativeBridge_nativeLastError"
    )
  endif()
endif()