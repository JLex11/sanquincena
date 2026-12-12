import { ReceiptScanner } from 'app-receiptscanner'
import { deletePocketQrFile, pickPocketQrFileName, pocketQrAbsolutePath } from './pocketQrFiles'

/**
 * JS bridge for vehicle document images (SOAT, tecnomecánica, tarjeta de
 * propiedad, licencia). Files land in the same private native image store as
 * the moto photo and pocket QRs (PocketQr directory, never pruned with
 * receipts); only bare file names cross to JS, exactly like photoFileName.
 * Gallery reuses the pocket-QR picker; scanner/camera have their own native
 * entries that persist straight into that store.
 */
const scanner = new ReceiptScanner()

export type VehicleDocumentCaptureSource = 'gallery' | 'scanner' | 'camera'

/** Captures one document image. Resolves the stored file name, or null when the user cancels. */
export async function captureVehicleDocumentFile(
  source: VehicleDocumentCaptureSource,
): Promise<string | null> {
  switch (source) {
    case 'gallery':
      return pickPocketQrFileName()
    case 'scanner':
      return scanner.scanVehicleDocument()
    case 'camera':
      return scanner.takeVehicleDocumentPhoto()
  }
}

/** False when the platform cannot present a document scanner (UI hides that option). */
export function supportsVehicleDocumentScanner(): boolean {
  try {
    return scanner.isDocumentScannerSupported()
  } catch {
    return false
  }
}

/**
 * Copies a receipt-store page (e.g. a freshly shared image held for its
 * destination choice) into the vehicle document store and resolves the new
 * file name, or null when the source page no longer exists. The receipt
 * page is kept; delete it once the adoption is saved.
 */
export async function adoptVehicleDocumentFromReceiptPage(
  fileName: string,
): Promise<string | null> {
  return scanner.adoptReceiptPageAsVehicleDocument(fileName)
}

/** Absolute path for renderer Image loading, or '' when unavailable/invalid. */
export function vehicleDocumentAbsolutePath(fileName: string): string {
  return pocketQrAbsolutePath(fileName)
}

/** Deletes one stored document file. Best-effort, like deletePocketQrFile. */
export async function deleteVehicleDocumentFile(fileName: string): Promise<void> {
  return deletePocketQrFile(fileName)
}
