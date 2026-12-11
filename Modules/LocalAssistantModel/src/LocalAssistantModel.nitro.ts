import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/LocalAssistantModel'

/** Hardware capability snapshot used to gate low-RAM devices (<3 GB) and tune thread count. */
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
  /** Raw JSON string produced by the model (constrained by GBNF grammar). */
  json: string
  durationMs: number
  prefillMs: number
  decodeMs: number
  tokensGenerated: number
  prefixCacheHit: boolean
  /** Empty when ok is true; diagnostic code/message otherwise. */
  error: string
}

@iOS({ language: 'swift', implementation: { className: 'HybridLocalAssistantModel' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridLocalAssistantModel' } })
export declare class LocalAssistantModel extends HybridObject {
  public constructor()

  /** Synchronous hardware inspection (RAM, CPU cores, recommended big-core thread count). */
  getDeviceProfile(): LocalModelDeviceProfile

  /** Synchronous status of the installed GGUF file and live native context. */
  getModelStatus(): LocalModelStatus

  /**
   * Stream-download a GGUF file into app-private storage (`files/local-model/`),
   * verifying SHA-256 (when non-empty) before atomic rename.
   */
  downloadModel(url: string, expectedSha256: string): Promise<boolean>

  /** Cancel an in-flight download and remove its temporary `.part` file. */
  cancelDownload(): void

  /** Subscribe to download progress updates. */
  setOnDownloadProgress(callback: (progress: LocalModelDownloadProgress) => void): void

  /** Clear the download progress callback. */
  clearOnDownloadProgress(): void

  /**
   * Copy a local GGUF file (e.g. pushed via `adb push` during QA) into
   * app-private storage so inference can be tested without a remote URL.
   */
  importLocalModelFile(sourcePath: string): Promise<boolean>

  /** Unload from RAM if loaded and delete the stored GGUF file. */
  deleteModel(): Promise<boolean>

  /**
   * Lazy-load the GGUF model with mmap (no mlock), n_ctx=512, KV q8_0,
   * flash_attn and prefill+cache the fixed `systemPrompt` KV prefix.
   */
  warmup(systemPrompt: string): Promise<boolean>

  /** Immediately release the native model and KV cache from RAM. */
  unload(): void

  /**
   * Run one FIFO-queued inference with greedy decoding, GBNF JSON grammar,
   * KV-prefix reuse for `systemPrompt`, and hard `maxTokens` cap (<= 96).
   */
  infer(
    systemPrompt: string,
    userPrompt: string,
    maxTokens: number,
  ): Promise<LocalInferenceResult>
}
