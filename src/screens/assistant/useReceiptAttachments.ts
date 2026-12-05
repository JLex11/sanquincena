import { useCallback, useEffect, useRef, useState } from 'react'
import { type ReceiptAddSummary, useReceipts } from '../../state/ReceiptStore'

export interface ReceiptAttachments {
  busy: boolean
  hint: string
  scanReceipt: () => void
  pasteImage: () => void
  pickImages: () => void
  dismissHint: () => void
}

const HINT_TIMEOUT_MS = 5000
const MAX_IMAGES = 10

interface RunOptions {
  emptyHint?: string
  failureHint?: string
}

/**
 * Bridges the native intake UIs with the chat: every successful attachment is
 * appended as one live receipt stack, while the queue keeps running in the
 * background through ReceiptStore.
 */
export function useReceiptAttachments(onAdded: (itemIds: string[]) => void): ReceiptAttachments {
  const { supportsCamera, scanDocument, takePhoto, pickImages, pasteImage } = useReceipts()
  const [busy, setBusy] = useState(false)
  const [hint, setHint] = useState('')
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const onAddedRef = useRef(onAdded)
  onAddedRef.current = onAdded

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (hint === '') return
    const timer = setTimeout(() => setHint(''), HINT_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [hint])

  const run = useCallback(async (task: () => Promise<ReceiptAddSummary>, options?: RunOptions) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setHint('')

    try {
      const summary = await task()
      if (!mountedRef.current) return

      if (summary.added.length > 0) {
        onAddedRef.current(summary.added)
        if (summary.duplicates > 0) {
          setHint(
            `Agregamos ${summary.added.length}. ${summary.duplicates} ya estaban en la lista.`,
          )
        }
        return
      }

      if (summary.duplicates > 0) {
        setHint('Esas imágenes ya estaban en la lista.')
        return
      }

      if (options?.emptyHint !== undefined) setHint(options.emptyHint)
    } catch {
      if (mountedRef.current) {
        setHint(options?.failureHint ?? 'No se pudo abrir la imagen. Inténtalo de nuevo.')
      }
    } finally {
      busyRef.current = false
      if (mountedRef.current) setBusy(false)
    }
  }, [])

  const scanReceipt = useCallback(() => {
    void run(
      async () => {
        if (supportsCamera) {
          try {
            return await scanDocument(MAX_IMAGES)
          } catch {
            // Play Services may not have the scanner model installed; fall back
            // to the system camera so the composer still works.
          }
        }
        return await takePhoto()
      },
      {
        failureHint: 'No se pudo abrir la cámara. Sube una captura desde el menú.',
      },
    )
  }, [run, scanDocument, supportsCamera, takePhoto])

  const pasteReceiptImage = useCallback(() => {
    void run(() => pasteImage(), {
      emptyHint: 'No hay una imagen en el portapapeles.',
      failureHint: 'No se pudo leer la imagen del portapapeles.',
    })
  }, [pasteImage, run])

  const pickReceiptImages = useCallback(() => {
    void run(() => pickImages(MAX_IMAGES), {
      failureHint: 'No se pudieron abrir las imágenes.',
    })
  }, [pickImages, run])

  const dismissHint = useCallback(() => setHint(''), [])

  return {
    busy,
    hint,
    scanReceipt,
    pasteImage: pasteReceiptImage,
    pickImages: pickReceiptImages,
    dismissHint,
  }
}
