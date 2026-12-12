import { ReceiptScanner } from 'app-receiptscanner'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { useActiveVehicle } from './financialSelectors'
import { useReceipts } from './ReceiptStore'

/**
 * Bridges the Android share sheet with the receipt store. The native module
 * copies shared images into the receipts directory and signals JS; this
 * component drains them, queues OCR through the store, and opens the right
 * screen for the user.
 */
export function ReceiptShareSync() {
  const { loaded, importSharedImages } = useReceipts()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const scanner = useMemo(() => new ReceiptScanner(), [])
  const supported = useMemo(() => {
    try {
      return scanner.isShareTargetSupported()
    } catch {
      return false
    }
  }, [scanner])

  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const loadedRef = useRef(loaded)
  loadedRef.current = loaded
  const vehicle = useActiveVehicle()
  const vehicleRef = useRef(vehicle)
  vehicleRef.current = vehicle
  const importRef = useRef(importSharedImages)
  importRef.current = importSharedImages
  const navigationRef = useRef(navigation)
  navigationRef.current = navigation

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const drain = useCallback(() => {
    // A cold start can deliver the native signal before the store finishes
    // loading and before this component subscribes. Keep the native queue
    // untouched and let the loaded effect drain it once.
    if (!supported || !mountedRef.current || !loadedRef.current || busyRef.current) return
    busyRef.current = true
    void (async () => {
      try {
        // A single shared image with a registered vehicle waits for the
        // destination chooser instead of going straight to OCR.
        const summary = await importRef.current({
          holdForDestination: vehicleRef.current !== undefined,
        })
        if (!mountedRef.current) return
        if (summary.heldItemId !== undefined) {
          navigationRef.current.navigate('SharedImageDestinationSheet', {
            itemId: summary.heldItemId,
            preselectedDocument: summary.destination === 'vehicle_document',
          })
          return
        }
        if (summary.added.length === 1) {
          const itemId = summary.added[0]
          if (itemId !== undefined) {
            navigationRef.current.navigate('ComprobanteReview', { itemId })
          }
          return
        }
        if (summary.added.length > 1) {
          navigationRef.current.navigate('Comprobantes')
          return
        }
        if (summary.duplicates > 0) {
          navigationRef.current.navigate('Comprobantes', {
            notice: 'Ese comprobante ya estaba en la lista.',
          })
          return
        }
        if (summary.error !== undefined) {
          navigationRef.current.navigate('Comprobantes', {
            notice: summary.error,
            noticeKind: 'error',
          })
        }
      } catch {
        if (mountedRef.current) {
          navigationRef.current.navigate('Comprobantes', {
            notice: 'No se pudo importar la imagen compartida.',
            noticeKind: 'error',
          })
        }
      } finally {
        busyRef.current = false
      }
    })()
  }, [supported])

  useEffect(() => {
    if (!supported) return
    scanner.setOnSharedImagesAvailable(() => void drain())
    return () => {
      scanner.clearOnSharedImagesAvailable()
    }
  }, [drain, scanner, supported])

  useEffect(() => {
    if (!supported || !loaded) return
    drain()
  }, [drain, loaded, supported])

  return null
}
