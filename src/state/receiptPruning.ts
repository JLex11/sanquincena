import type { ReceiptItem } from '../storage/receiptRepository'
import { isOpenReceipt } from '../storage/receiptRepository'

/**
 * File names that the native scanner must keep while pruning images.
 *
 * Open receipts stay available indefinitely so the user can retry or resolve
 * them; deleting their JPEG would make "Reintentar" fail. Failed receipts are
 * also protected because the UI still offers "Reintentar". Registered and
 * ignored receipts are not protected: their images are disposable once the
 * retention window passes.
 *
 * Only `pageFileNames` are returned: the native stores derive and protect each
 * page's thumbnail from its original file name.
 *
 * ReceiptStore should prune with:
 * `scanner.pruneFilesKeeping(settings.imageRetentionDays, keepFileNamesForOpenReceipts(itemsRef.current))`
 */
export function keepFileNamesForOpenReceipts(items: readonly ReceiptItem[]): string[] {
  const names = new Set<string>()
  for (const item of items) {
    if (!isOpenReceipt(item) && item.status !== 'failed') continue
    for (const fileName of item.pageFileNames) {
      if (fileName.length > 0) names.add(fileName)
    }
  }
  return [...names]
}
