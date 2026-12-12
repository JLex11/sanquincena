import { LocalAssistantModel } from 'app-localassistantmodel'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  buildChatPrompt,
  buildInboxPrompt,
  buildReceiptPrompt,
  type LocalModelTask,
} from '../domain/localModel'
import { createMemoryStore, createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import {
  clearLocalModelMisses,
  formatLocalModelMissesJsonl,
  LOCAL_MODEL_MMKV_ID,
  LOCAL_MODEL_SCHEMA_VERSION,
  type LocalModelMissEntry,
  type LocalModelSettings,
  loadLocalModelDocument,
  loadLocalModelMisses,
  normalizeLocalModelSettings,
  type RecordLocalModelMissInput,
  recordLocalModelMiss,
  saveLocalModelDocument,
} from '../storage/localModelRepository'
import { LocalInferenceQueue } from './localInferenceQueue'
import { installedModelRuntime } from './localModelRuntime'

/** Hardware capability snapshot used for device eligibility and thread selection. */
export interface LocalModelDeviceProfile {
  totalRamMb: number
  availableRamMb: number
  cpuCores: number
  recommendedThreads: number
  supported: boolean
  /** Empty when supported; short Spanish reason otherwise. */
  reason: string
}

/** Current installation and in-memory runtime state of the on-device GGUF model. */
export interface LocalModelStatus {
  installed: boolean
  loaded: boolean
  modelFileName: string
  sizeBytes: number
  activeThreads: number
  contextSize: number
  prefixCached: boolean
}

/** Streaming download progress event emitted during model installation. */
export interface LocalModelDownloadProgress {
  bytesDownloaded: number
  totalBytes: number
  /** 0..1 when totalBytes is known, otherwise -1. */
  progress: number
}

/** One structured inference result from the native llama.cpp engine. */
export interface LocalInferenceResult {
  ok: boolean
  /** Raw JSON string produced by the installed model. */
  json: string
  durationMs: number
  prefillMs: number
  decodeMs: number
  tokensGenerated: number
  prefixCacheHit: boolean
  /** Empty when ok is true; diagnostic code/message otherwise. */
  error: string
}

/** Structural view of the native hybrid object, without depending on its generated types. */
export interface LocalAssistantModelNative {
  getDeviceProfile(): LocalModelDeviceProfile
  getModelStatus(): LocalModelStatus
  downloadModel(url: string, expectedSha256: string): Promise<boolean>
  cancelDownload(): void
  setOnDownloadProgress(callback: (progress: LocalModelDownloadProgress) => void): void
  clearOnDownloadProgress(): void
  importLocalModelFile(sourcePath: string): Promise<boolean>
  deleteModel(): Promise<boolean>
  warmup(systemPrompt: string): Promise<boolean>
  unload(): void
  infer(systemPrompt: string, userPrompt: string, maxTokens: number): Promise<LocalInferenceResult>
}

export interface LocalModelContextValue {
  enabled: boolean
  setEnabled: (enabled: boolean) => void
  deviceProfile: LocalModelDeviceProfile
  status: LocalModelStatus
  downloadProgress: LocalModelDownloadProgress | null
  isDownloading: boolean
  downloadError: string | null
  modelUrl: string
  expectedSha256: string
  setModelConfig: (url: string, sha256: string) => void
  downloadModel: (url?: string, sha256?: string) => Promise<boolean>
  cancelDownload: () => void
  importLocalModelFile: (sourcePath: string) => Promise<boolean>
  deleteModel: () => Promise<boolean>
  warmup: () => Promise<boolean>
  unload: () => void
  inferChat: (
    text: string,
    todayISO: string,
    pocketNames: readonly string[],
  ) => Promise<string | null>
  inferInbox: (text: string, todayISO: string, issuerHint?: string) => Promise<string | null>
  inferReceipt: (text: string, todayISO: string) => Promise<string | null>
  misses: readonly LocalModelMissEntry[]
  recordMiss: (input: RecordLocalModelMissInput) => void
  clearMisses: () => void
  exportMissesJsonl: () => string
}

const LocalModelContext = createContext<LocalModelContextValue | null>(null)

export interface LocalModelProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
}

const FALLBACK_DEVICE_PROFILE: LocalModelDeviceProfile = {
  totalRamMb: 0,
  availableRamMb: 0,
  cpuCores: 0,
  recommendedThreads: 0,
  supported: false,
  reason: 'El modelo local no está disponible en este dispositivo.',
}

const FALLBACK_STATUS: LocalModelStatus = {
  installed: false,
  loaded: false,
  modelFileName: '',
  sizeBytes: 0,
  activeThreads: 0,
  contextSize: 0,
  prefixCached: false,
}

function readDeviceProfile(native: LocalAssistantModelNative | null): LocalModelDeviceProfile {
  if (native === null) return { ...FALLBACK_DEVICE_PROFILE }
  try {
    return native.getDeviceProfile()
  } catch {
    return { ...FALLBACK_DEVICE_PROFILE }
  }
}

function readStatus(native: LocalAssistantModelNative | null): LocalModelStatus {
  if (native === null) return { ...FALLBACK_STATUS }
  try {
    return native.getModelStatus()
  } catch {
    return { ...FALLBACK_STATUS }
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message !== '' ? error.message : fallback
}

/**
 * Inference goes through the native bridge, which can lose a promise when the
 * app is backgrounded mid-call. Reject instead of leaving callers waiting;
 * the infer methods turn that into their safe null fallback.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('La inferencia tardó demasiado.')), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

export function LocalModelProvider({ children, store: propStore }: LocalModelProviderProps) {
  // Lazy and safe: the native object is created on first use inside the
  // provider, never at module load. In tests or builds without the native
  // module this caches null and every action falls back instead of throwing.
  const nativeRef = useRef<LocalAssistantModelNative | null | undefined>(undefined)
  const getNative = useCallback((): LocalAssistantModelNative | null => {
    if (nativeRef.current !== undefined) return nativeRef.current
    try {
      const created: unknown = new LocalAssistantModel()
      nativeRef.current = created as LocalAssistantModelNative
    } catch {
      nativeRef.current = null
    }
    return nativeRef.current
  }, [])

  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    if (propStore !== undefined) {
      storeRef.current = propStore
    } else {
      try {
        storeRef.current = createMMKVStore(LOCAL_MODEL_MMKV_ID)
      } catch {
        storeRef.current = createMemoryStore()
      }
    }
  }

  const [settings, setSettings] = useState<LocalModelSettings>(
    () => loadLocalModelDocument(storeRef.current!).settings,
  )
  const [deviceProfile] = useState<LocalModelDeviceProfile>(() => readDeviceProfile(getNative()))
  const [status, setStatus] = useState<LocalModelStatus>(() => readStatus(getNative()))
  const [downloadProgress, setDownloadProgress] = useState<LocalModelDownloadProgress | null>(null)
  const [isDownloading, setIsDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [misses, setMisses] = useState<LocalModelMissEntry[]>(() =>
    loadLocalModelMisses(storeRef.current!),
  )

  const settingsRef = useRef<LocalModelSettings>(settings)
  settingsRef.current = settings
  const statusRef = useRef<LocalModelStatus>(status)
  statusRef.current = status
  const mountedRef = useRef(true)
  const cancelRequestedRef = useRef(false)
  const warmingRef = useRef(false)
  const inferringRef = useRef(false)
  const [inferenceQueue] = useState(() => new LocalInferenceQueue())

  const persistSettings = useCallback((next: LocalModelSettings) => {
    const normalized = normalizeLocalModelSettings(next)
    saveLocalModelDocument(storeRef.current!, {
      schemaVersion: LOCAL_MODEL_SCHEMA_VERSION,
      settings: normalized,
    })
    settingsRef.current = normalized
    setSettings(normalized)
  }, [])

  const refreshStatus = useCallback((): LocalModelStatus => {
    const next = readStatus(getNative())
    statusRef.current = next
    if (mountedRef.current) setStatus(next)
    return next
  }, [getNative])

  const unload = useCallback(() => {
    const native = nativeRef.current
    if (!native) return
    try {
      native.unload()
    } catch {
      // Unloading is best-effort.
    }
    // Avoid calling synchronous native.getModelStatus() right after enqueueing
    // unload, because an in-flight decode holds the native mutex.
    const next: LocalModelStatus = {
      ...statusRef.current,
      loaded: false,
      activeThreads: 0,
      prefixCached: false,
    }
    statusRef.current = next
    if (mountedRef.current) setStatus(next)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const native = getNative()
    if (native !== null) {
      try {
        native.setOnDownloadProgress((progress) => {
          if (!mountedRef.current || cancelRequestedRef.current) return
          setDownloadProgress(progress)
          setIsDownloading(true)
        })
      } catch {
        // Progress is best-effort; the download promise still reports the outcome.
      }
    }
    return () => {
      mountedRef.current = false
      inferenceQueue.clear()
      const current = nativeRef.current
      if (current) {
        try {
          current.clearOnDownloadProgress()
        } catch {
          // Nothing to clear if the native side is already gone.
        }
        try {
          current.unload()
        } catch {
          // Unloading on unmount is best-effort.
        }
      }
    }
  }, [getNative, inferenceQueue])

  const warmup = useCallback(async (): Promise<boolean> => {
    if (!mountedRef.current || !settingsRef.current.enabled || !statusRef.current.installed)
      return false
    if (warmingRef.current || inferringRef.current) return false
    const native = getNative()
    if (native === null) return false
    warmingRef.current = true
    try {
      const runtime = installedModelRuntime(statusRef.current.modelFileName)
      const ok = await native.warmup(runtime.systemPrompt)
      // A send can already be decoding on the native FIFO. Its mutex would
      // block the JS thread if we read synchronous status during inference.
      if (mountedRef.current && settingsRef.current.enabled && !inferringRef.current)
        refreshStatus()
      return ok
    } catch {
      return false
    } finally {
      warmingRef.current = false
    }
  }, [getNative, refreshStatus])

  // On low-RAM phones reserve speculative loading for an actual Assistant visit.
  const warmupAfterSetup = deviceProfile.totalRamMb >= 4096 ? warmup : undefined

  const setEnabled = useCallback(
    (enabled: boolean) => {
      persistSettings({ ...settingsRef.current, enabled })
      if (!enabled) {
        inferenceQueue.clear()
        unload()
      } else void warmupAfterSetup?.()
    },
    [inferenceQueue, persistSettings, unload, warmupAfterSetup],
  )

  const setModelConfig = useCallback(
    (url: string, sha256: string) => {
      persistSettings({ ...settingsRef.current, modelUrl: url, expectedSha256: sha256 })
    },
    [persistSettings],
  )

  const downloadModel = useCallback(
    async (url?: string, sha256?: string): Promise<boolean> => {
      const current = settingsRef.current
      const modelUrl = (url ?? current.modelUrl).trim()
      const next = normalizeLocalModelSettings({
        ...current,
        modelUrl,
        expectedSha256: sha256 ?? (modelUrl === current.modelUrl ? current.expectedSha256 : ''),
      })
      const { modelUrl: targetUrl, expectedSha256: targetSha256 } = next
      if (url !== undefined || sha256 !== undefined) {
        persistSettings(next)
      }
      if (targetUrl === '') {
        setDownloadError('Falta la URL del modelo.')
        return false
      }
      const native = getNative()
      if (native === null) {
        setDownloadError('El modelo local no está disponible en este dispositivo.')
        refreshStatus()
        return false
      }
      cancelRequestedRef.current = false
      setIsDownloading(true)
      setDownloadError(null)
      setDownloadProgress(null)
      try {
        const isLocalPath = targetUrl.startsWith('/') || targetUrl.startsWith('file://')
        const ok = isLocalPath
          ? await native.importLocalModelFile(
              targetUrl.startsWith('file://') ? targetUrl.slice('file://'.length) : targetUrl,
            )
          : await native.downloadModel(targetUrl, targetSha256)
        refreshStatus()
        if (!ok && !cancelRequestedRef.current) {
          setDownloadError('No se pudo descargar el modelo. Verifica la URL e inténtalo de nuevo.')
        }
        if (ok) void warmupAfterSetup?.()
        return ok
      } catch (error) {
        if (!cancelRequestedRef.current) {
          setDownloadError(errorMessage(error, 'No se pudo descargar el modelo.'))
        }
        refreshStatus()
        return false
      } finally {
        cancelRequestedRef.current = false
        if (mountedRef.current) {
          setIsDownloading(false)
          setDownloadProgress(null)
        }
      }
    },
    [getNative, persistSettings, refreshStatus, warmupAfterSetup],
  )

  const cancelDownload = useCallback(() => {
    cancelRequestedRef.current = true
    try {
      nativeRef.current?.cancelDownload()
    } catch {
      // Cancelling is best-effort.
    }
    setDownloadProgress(null)
  }, [])

  const importLocalModelFile = useCallback(
    async (sourcePath: string): Promise<boolean> => {
      const path = sourcePath.trim()
      if (path === '') {
        setDownloadError('Falta la ruta del archivo del modelo.')
        return false
      }
      const native = getNative()
      if (native === null) {
        setDownloadError('El modelo local no está disponible en este dispositivo.')
        return false
      }
      try {
        const ok = await native.importLocalModelFile(path)
        refreshStatus()
        if (!ok) {
          setDownloadError('No se pudo importar el archivo del modelo.')
        } else {
          setDownloadError(null)
          setDownloadProgress(null)
        }
        if (ok) void warmupAfterSetup?.()
        return ok
      } catch (error) {
        setDownloadError(errorMessage(error, 'No se pudo importar el archivo del modelo.'))
        refreshStatus()
        return false
      }
    },
    [getNative, refreshStatus, warmupAfterSetup],
  )

  const deleteModel = useCallback(async (): Promise<boolean> => {
    const native = getNative()
    if (native === null) {
      setDownloadError('El modelo local no está disponible en este dispositivo.')
      return false
    }
    try {
      const ok = await native.deleteModel()
      refreshStatus()
      if (!ok) {
        setDownloadError('No se pudo eliminar el modelo.')
      } else {
        setDownloadError(null)
        setDownloadProgress(null)
      }
      return ok
    } catch (error) {
      setDownloadError(errorMessage(error, 'No se pudo eliminar el modelo.'))
      refreshStatus()
      return false
    }
  }, [getNative, refreshStatus])

  const runInference = useCallback(
    async (task: LocalModelTask, prompt: string): Promise<string | null> => {
      if (!settingsRef.current.enabled || !statusRef.current.installed) return null
      const native = getNative()
      if (native === null) return null
      // Native code enforces the compute deadline. Allow time for bridge delivery.
      const timeoutMs = 12500
      const runtime = installedModelRuntime(statusRef.current.modelFileName)
      inferringRef.current = true
      try {
        const input = runtime.preparePrompt(task, prompt)
        const result = await withTimeout(native.infer(runtime.systemPrompt, input, 96), timeoutMs)
        if (!mountedRef.current || !settingsRef.current.enabled) return null
        if (
          !statusRef.current.installed ||
          installedModelRuntime(statusRef.current.modelFileName) !== runtime
        )
          return null
        if (result.ok && !statusRef.current.loaded) {
          const next: LocalModelStatus = {
            ...statusRef.current,
            loaded: true,
            prefixCached: result.prefixCacheHit,
          }
          statusRef.current = next
          if (mountedRef.current) setStatus(next)
        }
        return result.ok ? runtime.decode(task, result.json) : null
      } catch {
        return null
      } finally {
        inferringRef.current = false
      }
    },
    [getNative],
  )

  const inferPrompt = useCallback(
    (task: LocalModelTask, prompt: string) =>
      inferenceQueue.enqueue(task === 'CHAT', () => runInference(task, prompt)),
    [inferenceQueue, runInference],
  )

  const inferChat = useCallback(
    (text: string, todayISO: string, pocketNames: readonly string[]): Promise<string | null> =>
      inferPrompt('CHAT', buildChatPrompt(text, todayISO, pocketNames)),
    [inferPrompt],
  )

  const inferInbox = useCallback(
    (text: string, todayISO: string, issuerHint?: string): Promise<string | null> =>
      inferPrompt('INBOX', buildInboxPrompt(text, todayISO, issuerHint)),
    [inferPrompt],
  )

  const inferReceipt = useCallback(
    (text: string, todayISO: string): Promise<string | null> =>
      inferPrompt('RECEIPT', buildReceiptPrompt(text, todayISO)),
    [inferPrompt],
  )

  const recordMiss = useCallback((input: RecordLocalModelMissInput) => {
    const next = recordLocalModelMiss(storeRef.current!, input)
    if (mountedRef.current) setMisses(next)
  }, [])

  const clearMisses = useCallback(() => {
    clearLocalModelMisses(storeRef.current!)
    if (mountedRef.current) setMisses([])
  }, [])

  const exportMissesJsonl = useCallback(() => formatLocalModelMissesJsonl(misses), [misses])

  const value = useMemo<LocalModelContextValue>(
    () => ({
      enabled: settings.enabled,
      setEnabled,
      deviceProfile,
      status,
      downloadProgress,
      isDownloading,
      downloadError,
      modelUrl: settings.modelUrl,
      expectedSha256: settings.expectedSha256,
      setModelConfig,
      downloadModel,
      cancelDownload,
      importLocalModelFile,
      deleteModel,
      warmup,
      unload,
      inferChat,
      inferInbox,
      inferReceipt,
      misses,
      recordMiss,
      clearMisses,
      exportMissesJsonl,
    }),
    [
      settings.enabled,
      settings.modelUrl,
      settings.expectedSha256,
      setEnabled,
      deviceProfile,
      status,
      downloadProgress,
      isDownloading,
      downloadError,
      setModelConfig,
      downloadModel,
      cancelDownload,
      importLocalModelFile,
      deleteModel,
      warmup,
      unload,
      inferChat,
      inferInbox,
      inferReceipt,
      misses,
      recordMiss,
      clearMisses,
      exportMissesJsonl,
    ],
  )

  return <LocalModelContext.Provider value={value}>{children}</LocalModelContext.Provider>
}

export function useLocalModel(): LocalModelContextValue {
  const context = useContext(LocalModelContext)
  if (context === null) {
    throw new Error('useLocalModel debe utilizarse dentro de un LocalModelProvider.')
  }
  return context
}
