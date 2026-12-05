import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ReceiptScanner'

/** One stored page: normalized JPEG + thumbnail in the app's private storage. */
export interface ScanPage {
  /** File name inside the module's private receipts directory. Never an absolute path. */
  fileName: string
  thumbnailFileName: string
  /** SHA-256 of the normalized JPEG bytes; used to reject the same image twice. */
  contentHash: string
  width: number
  height: number
}

export interface ScanSession {
  cancelled: boolean
  /** 'document_scanner' | 'photo_picker' | 'camera' | 'clipboard' */
  source: string
  pages: ScanPage[]
}

/** One OCR line with normalized top-left coordinates in [0, 1]. */
export interface OcrLine {
  text: string
  confidence: number
  x: number
  y: number
  width: number
  height: number
}

export interface OcrResult {
  /** Lines joined with \n in reading order. */
  text: string
  lines: OcrLine[]
  durationMs: number
}

@iOS({ language: 'swift', implementation: { className: 'HybridReceiptScanner' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridReceiptScanner' } })
export declare class ReceiptScanner extends HybridObject {
  public constructor()

  /** False when the platform cannot present a camera-based document scanner. */
  isDocumentScannerSupported(): boolean

  /** Present the native document scanner with automatic edge detection. */
  scanDocument(maxPages: number): Promise<ScanSession>

  /** Pick one or more images from the system photo picker (no permission prompt). */
  pickImages(maxImages: number): Promise<ScanSession>

  /** Capture a single photo with the system camera UI. */
  takePhoto(): Promise<ScanSession>

  /** Import an image currently on the system clipboard, if there is one. */
  readClipboardImage(): Promise<ScanSession>

  /** Run on-device OCR over a previously stored page. */
  recognize(fileName: string): Promise<OcrResult>

  /** Absolute path for renderer Image loading. */
  absolutePath(fileName: string): string

  /** Delete a stored page and its thumbnail. */
  deleteFile(fileName: string): Promise<boolean>

  /** Delete every stored page. */
  clearFiles(): Promise<boolean>

  /** Delete stored pages older than `maxAgeDays`. Returns how many were removed. */
  pruneFiles(maxAgeDays: number): Promise<number>

  /**
   * Delete stored pages older than `maxAgeDays` while keeping every page whose
   * file name is listed in `keepFileNames` (and its thumbnail). Returns how many
   * were removed.
   */
  pruneFilesKeeping(maxAgeDays: number, keepFileNames: string[]): Promise<number>
}
