import { ReceiptScanner } from 'app-receiptscanner'

/**
 * JS bridge to the native pocket-QR file store (private `PocketQr`
 * directory in the ReceiptScanner module) and text clipboard writes.
 * A QR image is referenced from `Pocket.qrFileName` by file name only;
 * these helpers never expose absolute paths outside the module.
 */
const scanner = new ReceiptScanner()

/** Picks one image from the system photo picker and stores it as a PNG QR. Resolves null when the user cancels. */
export async function pickPocketQrFileName(): Promise<string | null> {
  return scanner.pickPocketQrImage()
}

/** Absolute path for renderer Image loading, or '' when unavailable/invalid. */
export function pocketQrAbsolutePath(fileName: string): string {
  try {
    return scanner.pocketQrAbsolutePath(fileName)
  } catch {
    return ''
  }
}

/** Deletes one stored QR file. Best-effort: failures are swallowed so a locked file never blocks saving. */
export async function deletePocketQrFile(fileName: string): Promise<void> {
  try {
    await scanner.deletePocketQrFile(fileName)
  } catch {
    // Best-effort cleanup; an orphaned file is harmless private storage.
  }
}

/** Deletes every stored QR file (data reset). Best-effort like deletePocketQrFile. */
export async function clearPocketQrFiles(): Promise<void> {
  try {
    await scanner.clearPocketQrFiles()
  } catch {
    // Best-effort cleanup on reset.
  }
}

/** Copies text to the system clipboard. Resolves false when there is nothing to copy or it fails. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (text === '') return false
  try {
    return await scanner.copyTextToClipboard(text)
  } catch {
    return false
  }
}
