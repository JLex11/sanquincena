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
  /** 'document_scanner' | 'photo_picker' | 'camera' | 'clipboard' | 'share' */
  source: string
  pages: ScanPage[]
}

/** Pages received from the Android share sheet. */
export interface SharedImagesResult {
  /** Pages normalized into the receipt store, ready for OCR. */
  pages: ScanPage[]
  /** Empty unless nothing could be imported; user-facing copy otherwise. */
  error: string
  /**
   * '' for regular shares, 'vehicle_document' when the share arrived through
   * the Documents activity-alias. Mixed queues without a single origin drain
   * as '' (regular destination chooser).
   */
  destination: string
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

  /** False when the platform cannot receive images from the system share sheet. */
  isShareTargetSupported(): boolean

  /**
   * Drains images shared from other apps. Pages are already normalized into the
   * receipt store; an empty `pages` list with `error` means nothing was imported.
   */
  takeSharedImages(): Promise<SharedImagesResult>

  /** Fired after shared images were copied into the receipt store. */
  setOnSharedImagesAvailable(callback: () => void): void

  clearOnSharedImagesAvailable(): void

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

  /**
   * Pick one QR image, stored as PNG in the PocketQr directory (separate from
   * receipts so receipt pruning never deletes it). Resolves the stored file
   * name, or null when the user cancels.
   */
  pickPocketQrImage(): Promise<string | null>

  /**
   * Scan one page with the document scanner and store it in the PocketQr
   * directory (same private store as pickPocketQrImage, never pruned with
   * receipts). Used for vehicle documents. Resolves null on cancel.
   */
  scanVehicleDocument(): Promise<string | null>

  /**
   * Capture one photo with the system camera and store it in the PocketQr
   * directory. Used for vehicle documents. Resolves null on cancel.
   */
  takeVehicleDocumentPhoto(): Promise<string | null>

  /**
   * Copies one receipt-store page into the PocketQr directory (the vehicle
   * document store) as a new PNG and resolves its file name, or null when
   * the source page no longer exists. The receipt page itself is kept; JS
   * deletes it once the adoption is saved.
   */
  adoptReceiptPageAsVehicleDocument(fileName: string): Promise<string | null>

  /** Absolute path for a PocketQr file name, for renderer Image loading. */
  pocketQrAbsolutePath(fileName: string): string

  /** Delete a stored PocketQr file. */
  deletePocketQrFile(fileName: string): Promise<boolean>

  /** Delete every stored PocketQr file. */
  clearPocketQrFiles(): Promise<boolean>

  /** Copy plain text to the system clipboard. Resolves false for empty text. */
  copyTextToClipboard(text: string): Promise<boolean>
}
