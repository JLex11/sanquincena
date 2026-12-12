package com.margelo.nitro.app.localassistantmodel

import android.app.ActivityManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ThreadFactory

/**
 * Android implementation of the LocalAssistantModel HybridObject.
 *
 * Threading model: warmup/infer/unload/deleteModel all run on one
 * shared FIFO single-thread executor (the native engine is a process
 * singleton, so every Hybrid instance queues on the same thread);
 * Download, import and deletion of model files serialize on a second
 * single-thread IO executor so a long transfer never blocks inference.
 * Progress callbacks use callAndForget from the IO thread. The application
 * context comes from AndroidHost (same pattern as HybridReceiptScanner) and
 * is held only for the process lifetime through ComponentCallbacks2.
 */
class HybridLocalAssistantModel : HybridLocalAssistantModelSpec() {

  companion object : HybridLocalAssistantModelSpec.Companion {
    private const val TAG = "LocalAssistantModel"
    private const val INFERENCE_MIN_MIB = 512
    // Reserve the native working set in addition to the normal inference floor.
    // The mapped weights are reclaimable, the context and repacked CPU buffers aren't.
    private const val WARMUP_RESERVE_MIB = 192

    override fun constructor() = HybridLocalAssistantModel()

    private fun daemonThreadFactory(prefix: String): ThreadFactory =
      ThreadFactory { runnable ->
        Thread(runnable, prefix).apply { isDaemon = true }
      }

    // FIFO queue for every native engine operation.
    private val engineExecutor =
      Executors.newSingleThreadExecutor(daemonThreadFactory("LocalAssistantModel"))

    @Volatile private var loadedFingerprint: String? = null
    // Engine FIFO only. A send queued during a cold warmup still pays that load.
    private var lastColdWarmupEndMs = 0L

    // All instances share the same model and temporary files.
    private val downloadExecutor =
      Executors.newSingleThreadExecutor(daemonThreadFactory("LocalModelDownload"))
    private val downloadLock = Any()
    private var activeDownloader: ModelDownloader? = null

    @Volatile private var memoryCallbackRegistered = false
    private val memoryCallbackLock = Any()

    @Volatile private var bigCoresCache = 0

    /**
     * Application context from the NitroUI host: AndroidHost.context
     * wraps the Activity, AndroidHost.activity is the fallback when
     * only the activity is attached. Null while detached.
     */
    fun currentApplicationContext(): Context? {
      val viaHost = runCatching { AndroidHost.context }.getOrNull()
      if (viaHost != null) {
        return viaHost.applicationContext
      }
      return runCatching { AndroidHost.activity }.getOrNull()?.applicationContext
    }

    /** Queues a native unload on the engine FIFO (never runs inline). */
    fun enqueueUnload() {
      runCatching { LlamaNativeBridge.nativeCancelInference() }
      try {
        engineExecutor.execute {
          try {
            LlamaNativeBridge.nativeUnload()
          } catch (_: Throwable) {
            // Library absent (e.g. stub build): nothing to release.
          }
        }
      } catch (_: Throwable) {
        // Executor unavailable; the next warmup/infer reloads cleanly.
      }
    }

    private val memoryCallbacks =
      object : ComponentCallbacks2 {
        @Suppress("DEPRECATION")
        override fun onTrimMemory(level: Int) {
          if (level == ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN ||
              level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW ||
              level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
            enqueueUnload()
          }
        }

        @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
        override fun onLowMemory() {
          enqueueUnload()
        }

        override fun onConfigurationChanged(newConfig: Configuration) {
          // Configuration changes do not affect the loaded model.
        }
      }

    /**
     * Registers the trim-memory callback on the application context,
     * exactly once per process. The callback references only the static
     * engine queue, so it can never leak an Activity.
     */
    fun ensureMemoryCallbacksRegistered() {
      if (memoryCallbackRegistered) {
        return
      }
      val context = currentApplicationContext() ?: return
      synchronized(memoryCallbackLock) {
        if (!memoryCallbackRegistered) {
          context.registerComponentCallbacks(memoryCallbacks)
          runCatching { context.getExternalFilesDir(null) }
          memoryCallbackRegistered = true
        }
      }
    }

    private fun readIntFile(path: String): Int? =
      try {
        File(path).readText().trim().toIntOrNull()
      } catch (_: Throwable) {
        null
      }

    private fun countBigCoresByCapacity(cores: Int): Int {
      val capacities = mutableListOf<Int>()
      for (index in 0 until cores) {
        val capacity =
          readIntFile("/sys/devices/system/cpu/cpu" + index + "/cpu_capacity")
            ?: return 0
        capacities.add(capacity)
      }
      val maxCapacity = capacities.maxOrNull() ?: return 0
      if (maxCapacity <= 0) {
        return 0
      }
      // Include both prime and big performance clusters (e.g. 1+3+4 or 4+4),
      // excluding only low-power efficiency cores.
      val threshold = maxCapacity * 60 / 100
      return capacities.count { it >= threshold }
    }

    private fun countBigCoresByMaxFreq(cores: Int): Int {
      val frequencies = mutableListOf<Int>()
      for (index in 0 until cores) {
        val frequency =
          readIntFile(
              "/sys/devices/system/cpu/cpu" + index + "/cpufreq/cpuinfo_max_freq")
            ?: return 0
        frequencies.add(frequency)
      }
      val maxFrequency = frequencies.maxOrNull() ?: return 0
      if (maxFrequency <= 0) {
        return 0
      }
      // Cores within 15% of the top frequency count as the big cluster.
      val threshold = maxFrequency * 85 / 100
      return frequencies.count { it >= threshold }
    }

    /**
     * Number of performance cores: cpu_capacity clusters first, then
     * cpuinfo_max_freq clusters, then the usual half-of-the-cores
     * big.LITTLE split. Cached after the first (sysfs) probe.
     */
    fun estimateBigCores(totalCores: Int): Int {
      val cached = bigCoresCache
      if (cached > 0) {
        return cached
      }
      val cores = totalCores.coerceAtLeast(1)
      var bigCores = countBigCoresByCapacity(cores)
      if (bigCores <= 0) {
        bigCores = countBigCoresByMaxFreq(cores)
      }
      if (bigCores <= 0) {
        bigCores = (cores + 1) / 2
      }
      bigCores = bigCores.coerceIn(1, cores)
      bigCoresCache = bigCores
      return bigCores
    }
  }

  @Volatile
  private var progressCallback: Callback<(progress: LocalModelDownloadProgress) -> Unit>? =
    null

  init {
    ensureMemoryCallbacksRegistered()
  }

  private fun appContextOrNull(): Context? {
    ensureMemoryCallbacksRegistered()
    return currentApplicationContext()
  }

  override fun getDeviceProfile(): LocalModelDeviceProfile {
    ensureMemoryCallbacksRegistered()
    val cpuCoresInt = Runtime.getRuntime().availableProcessors()
    val bigCores = estimateBigCores(cpuCoresInt)
    val recommendedThreads = bigCores.coerceIn(2, 4).toDouble()

    val context = currentApplicationContext()
    val manager =
      context?.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
    if (manager == null) {
      return LocalModelDeviceProfile(
        totalRamMb = 0.0,
        availableRamMb = 0.0,
        cpuCores = cpuCoresInt.toDouble(),
        recommendedThreads = recommendedThreads,
        supported = false,
        reason = "Información del dispositivo no disponible.",
      )
    }

    val memoryInfo = ActivityManager.MemoryInfo()
    manager.getMemoryInfo(memoryInfo)
    val totalRamMb = memoryInfo.totalMem.toDouble() / (1024.0 * 1024.0)
    val availableRamMb = memoryInfo.availMem.toDouble() / (1024.0 * 1024.0)
    // Android reports usable memory after hardware reservations on nominal 3 GB devices.
    val supported = totalRamMb >= 2560.0
    return LocalModelDeviceProfile(
      totalRamMb = totalRamMb,
      availableRamMb = availableRamMb,
      cpuCores = cpuCoresInt.toDouble(),
      recommendedThreads = if (totalRamMb < 4096) 2.0 else recommendedThreads,
      supported = supported,
      reason =
        if (supported) {
          ""
        } else {
          "RAM insuficiente: se requieren al menos 2560 MiB disponibles para el sistema."
        },
    )
  }

  override fun getModelStatus(): LocalModelStatus {
    ensureMemoryCallbacksRegistered()
    val context = currentApplicationContext()
    val installedFile =
      context?.let { ModelDownloader.installedModelFile(it) }
    val nativeStatus =
      try {
        LlamaNativeBridge.nativeGetStatus()
      } catch (_: Throwable) {
        null
      }
    return LocalModelStatus(
      installed = installedFile != null,
      loaded = nativeStatus?.loaded ?: false,
      modelFileName = installedFile?.name.orEmpty(),
      sizeBytes = installedFile?.length()?.toDouble() ?: 0.0,
      activeThreads = nativeStatus?.activeThreads?.toDouble() ?: 0.0,
      contextSize = nativeStatus?.contextSize?.toDouble() ?: 0.0,
      prefixCached = nativeStatus?.prefixCached ?: false,
    )
  }

  // Only the final rename and the release of the previous mmap need to
  // serialize with inference. Hashing and copying stay on the IO thread.
  private fun installer(context: Context) = ModelDownloader(context) { commit ->
    engineExecutor.submit {
      commit()
      loadedFingerprint = null
      runCatching { LlamaNativeBridge.nativeUnload() }
    }.get()
  }

  override fun downloadModel(url: String, expectedSha256: String): Promise<Boolean> {
    val promise = Promise<Boolean>()
    val context = appContextOrNull()
    if (context == null) {
      promise.reject(IllegalStateException("No hay una ventana disponible."))
      return promise
    }
    synchronized(downloadLock) {
      if (activeDownloader != null) {
        promise.reject(IllegalStateException("download_already_in_progress"))
        return promise
      }
      val downloader = installer(context)
      activeDownloader = downloader
      try {
        downloadExecutor.execute {
          val outcome = runCatching {
            downloader.download(url, expectedSha256) { progress ->
              progressCallback?.callAndForget(progress)
            }
          }
          synchronized(downloadLock) {
            activeDownloader = null
          }
          outcome.fold({ promise.resolve(it) }, { promise.reject(it) })
        }
      } catch (error: Throwable) {
        activeDownloader = null
        promise.reject(error)
      }
    }
    return promise
  }

  override fun cancelDownload() {
    ensureMemoryCallbacksRegistered()
    val downloader = synchronized(downloadLock) {
      val active = activeDownloader
      if (active == null) {
        currentApplicationContext()?.let { context ->
          // Clean up stale partial files before accepting a new download.
          downloadExecutor.execute {
            runCatching { ModelDownloader.partFile(context).delete() }
          }
        }
      }
      active
    }
    downloader?.cancel()
  }

  override fun setOnDownloadProgress(
    callback: Callback<(progress: LocalModelDownloadProgress) -> Unit>
  ) {
    ensureMemoryCallbacksRegistered()
    progressCallback = callback
  }

  override fun clearOnDownloadProgress() {
    progressCallback = null
  }

  override fun importLocalModelFile(sourcePath: String): Promise<Boolean> {
    val promise = Promise<Boolean>()
    val context = appContextOrNull()
    if (context == null) {
      promise.reject(IllegalStateException("No hay una ventana disponible."))
      return promise
    }
    val downloader = installer(context)
    try {
      downloadExecutor.execute {
        try {
          promise.resolve(downloader.importLocal(sourcePath))
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
    } catch (error: Throwable) {
      promise.reject(error)
    }
    return promise
  }

  override fun deleteModel(): Promise<Boolean> {
    val promise = Promise<Boolean>()
    val context = appContextOrNull()
    if (context == null) {
      promise.reject(IllegalStateException("No hay una ventana disponible."))
      return promise
    }
    try {
      val downloadToCancel = synchronized(downloadLock) {
        downloadExecutor.execute {
          try {
            // Prior writers have finished. Keep later writes queued until
            // the engine releases its model and the files are removed.
            val deleted = engineExecutor.submit<Boolean> {
              try {
                LlamaNativeBridge.nativeUnload()
              } catch (_: Throwable) {
                // Nothing loaded / library stub: deletion still proceeds.
              }
              loadedFingerprint = null
              ModelDownloader(context).deleteModelFiles()
            }.get()
            if (!deleted) throw IllegalStateException("model_delete_failed")
            promise.resolve(true)
          } catch (error: Throwable) {
            promise.reject(error)
          }
        }
        activeDownloader
      }
      downloadToCancel?.cancel()
    } catch (error: Throwable) {
      promise.reject(error)
    }
    return promise
  }

  override fun warmup(systemPrompt: String): Promise<Boolean> {
    val promise = Promise<Boolean>()
    val context = appContextOrNull()
    if (context == null) {
      promise.resolve(false)
      return promise
    }
    try {
      engineExecutor.execute {
        try {
          promise.resolve(warmupOnEngineThread(context, systemPrompt))
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
    } catch (error: Throwable) {
      promise.reject(error)
    }
    return promise
  }

  private fun warmupOnEngineThread(context: Context, systemPrompt: String): Boolean {
    val file = ModelDownloader.installedModelFile(context) ?: return false
    val profile = getDeviceProfile()
    if (!profile.supported || constrained(context)) return false
    val lowRam = profile.totalRamMb < 4096
    if (lowRam && file.name != ModelDownloader.V31_FILE_NAME) return false
    val started = SystemClock.elapsedRealtime()
    val status = LlamaNativeBridge.nativeGetStatus()
    if (lowRam && !status.loaded && profile.availableRamMb < INFERENCE_MIN_MIB + WARMUP_RESERVE_MIB) {
      android.util.Log.i(TAG, "warmup skipped availableMiB=${profile.availableRamMb.toInt()}")
      return false
    }
    if (!ensureLoadedOnEngineThread(file, profile.recommendedThreads.toInt())) return false
    val ready = SystemClock.elapsedRealtime()
    val batch = prefillThreads(profile, file)
    val ok = runCatching { LlamaNativeBridge.nativeWarmup(systemPrompt, batch) }.getOrDefault(false)
    if (!status.loaded) {
      lastColdWarmupEndMs = SystemClock.elapsedRealtime()
      val underPressure = lowRam &&
        (constrained(context) || getDeviceProfile().availableRamMb < INFERENCE_MIN_MIB)
      if (!ok || underPressure) {
        LlamaNativeBridge.nativeUnload()
        loadedFingerprint = null
        return false
      }
    }
    android.util.Log.i(TAG, "warmup ok=$ok setup=${ready - started}ms " +
      "prefix=${SystemClock.elapsedRealtime() - ready}ms batch=$batch availableMiB=${profile.availableRamMb.toInt()}")
    return ok
  }

  override fun unload() {
    ensureMemoryCallbacksRegistered()
    enqueueUnload()
  }

  override fun infer(
    systemPrompt: String,
    userPrompt: String,
    maxTokens: Double,
  ): Promise<LocalInferenceResult> {
    val promise = Promise<LocalInferenceResult>()
    val context = appContextOrNull()
    val queuedAt = SystemClock.elapsedRealtime()
    try {
      engineExecutor.execute {
        val result =
          try {
            inferOnEngineThread(context, systemPrompt, userPrompt, maxTokens, queuedAt)
          } catch (_: Throwable) {
            inferenceFailure("native_infer_failed")
          }
        promise.resolve(result)
      }
    } catch (error: Throwable) {
      promise.resolve(inferenceFailure("native_infer_failed"))
    }
    return promise
  }

  // ---- Engine-thread helpers (only called from engineExecutor) ----

  private fun constrained(context: Context): Boolean {
    val manager = context.getSystemService(ActivityManager::class.java) ?: return true
    val memory = ActivityManager.MemoryInfo()
    manager.getMemoryInfo(memory)
    if (memory.lowMemory || memory.availMem - memory.threshold < 384L * 1024 * 1024) return true
    val power = context.getSystemService(PowerManager::class.java) ?: return false
    return power.isPowerSaveMode ||
      (Build.VERSION.SDK_INT >= 29 && power.currentThermalStatus >= PowerManager.THERMAL_STATUS_MODERATE)
  }

  private val tuning = DecodeTuning()

  private fun prefillThreads(profile: LocalModelDeviceProfile, file: File): Int {
    val cores = profile.cpuCores.toInt()
    if (profile.totalRamMb < 4096) {
      // The A20 benefits from parallel prompt evaluation but decodes with two workers.
      return if (cores >= 8 && file.name == ModelDownloader.V31_FILE_NAME) 6 else 2
    }
    return minOf(6, cores, estimateBigCores(cores) + 1)
  }

  private fun fingerprintOf(file: File): String =
    file.absolutePath + ":" + file.length().toString() + ":" +
      file.lastModified().toString()

  private fun nativeErrorOr(fallback: String): String {
    val nativeError =
      try {
        LlamaNativeBridge.nativeLastError()
      } catch (_: Throwable) {
        ""
      }
    return if (nativeError.isNotBlank()) nativeError else fallback
  }

  /**
   * Loads [file] into the native engine unless it is already the loaded
   * model. A replaced file (download/import over a loaded model) has a
   * different fingerprint and forces an unload+reload, because the
   * mmap of the old inode would otherwise keep serving stale weights.
   */
  private fun ensureLoadedOnEngineThread(
    file: File,
    threads: Int = getDeviceProfile().recommendedThreads.toInt(),
  ): Boolean {
    val fingerprint = fingerprintOf(file)
    val status =
      try {
        LlamaNativeBridge.nativeGetStatus()
      } catch (_: Throwable) {
        null
      }
    if (status?.loaded == true && loadedFingerprint != fingerprint) {
      try {
        LlamaNativeBridge.nativeUnload()
      } catch (_: Throwable) {
        return false
      }
      loadedFingerprint = null
    }
    val ok =
      try {
        LlamaNativeBridge.nativeLoad(file.absolutePath, threads)
      } catch (_: Throwable) {
        false
      }
    loadedFingerprint = if (ok) fingerprint else null
    return ok
  }

  private fun inferenceFailure(error: String): LocalInferenceResult =
    LocalInferenceResult(
      ok = false,
      json = "",
      durationMs = 0.0,
      prefillMs = 0.0,
      decodeMs = 0.0,
      tokensGenerated = 0.0,
      prefixCacheHit = false,
      error = error,
    )

  private fun inferOnEngineThread(
    context: Context?,
    systemPrompt: String,
    userPrompt: String,
    maxTokens: Double,
    queuedAt: Long,
  ): LocalInferenceResult {
    if (context == null) {
      return inferenceFailure("context_unavailable")
    }
    val started = SystemClock.elapsedRealtime()
    val warm = LlamaNativeBridge.nativeGetStatus().loaded
    val deadline = queuedAt + if (warm && queuedAt > lastColdWarmupEndMs) 4500L else 12000L
    if (started >= deadline) return inferenceFailure("queue_timeout")
    val profile = getDeviceProfile()
    if (!profile.supported) return inferenceFailure("unsupported_device")
    val limited = constrained(context)
    if (limited && !userPrompt.startsWith("[CHAT]")) return inferenceFailure("resource_pressure")
    if (profile.availableRamMb < INFERENCE_MIN_MIB) return inferenceFailure("memory_pressure")
    val maxThreads = profile.recommendedThreads.toInt()
    val threads = if (limited) 2 else tuning.select(maxThreads)
    val file = ModelDownloader.installedModelFile(context) ?: return inferenceFailure("model_not_found")
    val batchThreads = if (limited) 2 else prefillThreads(profile, file)
    if (!ensureLoadedOnEngineThread(file, threads)) {
      val loadErr = nativeErrorOr("model_load_failed")
      android.util.Log.e("LocalAssistantModel", "load failed: $loadErr")
      return inferenceFailure(loadErr)
    }

    val ready = SystemClock.elapsedRealtime()
    if (ready >= deadline) return inferenceFailure("load_timeout")
    val native =
      try {
        LlamaNativeBridge.nativeInfer(
          systemPrompt,
          userPrompt,
          maxTokens.toInt(),
          deadline - ready,
          batchThreads,
        )
      } catch (error: Throwable) {
        return inferenceFailure(
          error.message?.takeIf { it.isNotBlank() } ?: "native_infer_failed")
      }
    if (!limited && native.ok && native.prefixCacheHit && native.tokensGenerated >= 16) {
      tuning.observe(threads, native.decodeMs / (native.tokensGenerated - 1))
    }
    android.util.Log.i(
      "LocalAssistantModel",
      "queue=${started - queuedAt}ms setup=${ready - started}ms threads=$threads batch=$batchThreads " +
        "infer ok=${native.ok} dur=${native.durationMs.toInt()}ms prefill=${native.prefillMs.toInt()}ms decode=${native.decodeMs.toInt()}ms tok=${native.tokensGenerated} cacheHit=${native.prefixCacheHit} err=${native.error}",
    )
    return LocalInferenceResult(
      ok = native.ok,
      json = native.json,
      durationMs = native.durationMs,
      prefillMs = native.prefillMs,
      decodeMs = native.decodeMs,
      tokensGenerated = native.tokensGenerated.toDouble(),
      prefixCacheHit = native.prefixCacheHit,
      error =
        if (native.ok) {
          ""
        } else if (native.error.isNotBlank()) {
          native.error
        } else {
          "inference_failed"
        },
    )
  }
}
