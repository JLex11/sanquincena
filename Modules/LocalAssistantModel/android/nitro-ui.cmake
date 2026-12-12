# LocalAssistantModel: llama.cpp (CPU-only) for Android.
#
# Included by .nitro/android/modules.cmake after the LocalAssistantModel
# target and its sources (cpp/*.cpp + android/src/main/cpp/*.cpp) are
# declared. FetchContent downloads ggml-org/llama.cpp once at configure
# time; CPU variants share ggml-base on arm64 so the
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
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
if(ANDROID AND ANDROID_ABI STREQUAL "arm64-v8a")
  set(GGML_BACKEND_DL ON CACHE BOOL "" FORCE)
  set(GGML_CPU_ARM_ARCH "armv8-a" CACHE STRING "" FORCE)
endif()

if(NOT TARGET llama)
  FetchContent_Declare(
    llama_cpp
    URL https://codeload.github.com/ggml-org/llama.cpp/tar.gz/cbd1574123ad169b0cb8aaa6f0d477728418db36
    URL_HASH SHA256=1ac81bd6f0a640ac573199357361a6e4fc5527329e2fbc71df23f1c5225d78cc
  )
  if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(BUILD_SHARED_LIBS ON)
  endif()
  FetchContent_MakeAvailable(llama_cpp)
  set(BUILD_SHARED_LIBS OFF)
endif()

if(ANDROID_ABI STREQUAL "arm64-v8a")
  # Keep optional instructions confined to loadable CPU backends. Reuse the
  # pinned ggml CPU source list and definitions, including Q8 repacking.
  function(sq_cpu_variant name arch)
    get_target_property(sources ggml-cpu SOURCES)
    get_target_property(source_dir ggml-cpu SOURCE_DIR)
    list(TRANSFORM sources PREPEND "${source_dir}/" REGEX "^[^/]")
    add_library(${name} MODULE ${sources})
    target_include_directories(${name} PRIVATE $<TARGET_PROPERTY:ggml-cpu,INCLUDE_DIRECTORIES>)
    target_compile_definitions(${name} PRIVATE $<TARGET_PROPERTY:ggml-cpu,COMPILE_DEFINITIONS>)
    target_compile_options(${name} PRIVATE -march=${arch})
    target_link_libraries(${name} PRIVATE ggml-base)
    add_dependencies(ggml ${name})
  endfunction()
  sq_cpu_variant(sq-dotprod armv8-a+dotprod)
  sq_cpu_variant(sq-i8mm armv8-a+dotprod+i8mm)
  set_target_properties(llama ggml ggml-base ggml-cpu sq-dotprod sq-i8mm PROPERTIES
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_LIBRARY_OUTPUT_DIRECTORY}")
  target_include_directories(LocalAssistantModel PRIVATE "${llama_cpp_SOURCE_DIR}/ggml/src")
  target_compile_definitions(LocalAssistantModel PRIVATE SQ_ARM_DISPATCH)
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
