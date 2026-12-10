import { QuickAddOverlay } from 'app-quickaddoverlay'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { MovementDraft } from '../domain/chat/types'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { useClosingSummary, useFinancialState } from './financialSelectors'

const SHORTCUT_DELAY_MS = 180

function parseShortcutIds(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((value): value is string => typeof value === 'string' && value !== '')
  } catch {
    return []
  }
}

const INCOME_DRAFT: MovementDraft = {
  kind: 'income',
  frequency: 'once',
  pocketId: 'operating',
  provenance: {},
  ambiguousAmount: false,
}

/**
 * Drains launcher shortcut taps queued by the native ShortcutBridge
 * (sanquincena://shortcut/<id>) and routes them like the matching in-app flows.
 */
export function ShortcutSync() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const overlay = useMemo(() => new QuickAddOverlay(), [])
  const state = useFinancialState()
  const closing = useClosingSummary()

  const busyRef = useRef(false)
  const queueRef = useRef<string[]>([])
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)
  const initializedRef = useRef(state.initialized)
  initializedRef.current = state.initialized
  const closingRef = useRef(closing)
  closingRef.current = closing
  const navigationRef = useRef(navigation)
  navigationRef.current = navigation

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      queueRef.current = []
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      busyRef.current = false
    }
  }, [])

  const openShortcut = useCallback((id: string) => {
    const navigateNested = navigationRef.current.navigate as unknown as (
      name: string,
      params: unknown,
    ) => void
    switch (id) {
      case 'gasto':
        navigationRef.current.navigate('MovimientoFormSheet', {})
        break
      case 'ingreso':
        navigationRef.current.navigate('MovimientoFormSheet', { draft: INCOME_DRAFT })
        break
      case 'escanear':
        navigationRef.current.navigate('EscanearComprobante')
        break
      case 'cierre': {
        const view = closingRef.current
        if (view.pending && view.summary !== null) {
          navigateNested('MainTabs', {
            screen: 'HoyTab',
            params: {
              screen: 'CierreQuincenaSheet',
              params: { periodKey: view.summary.periodKey },
            },
          })
        } else {
          navigateNested('MainTabs', { screen: 'HoyTab', params: { screen: 'HoyHome' } })
        }
        break
      }
      default:
        break
    }
  }, [])

  const pumpQueue = useCallback(() => {
    const next = queueRef.current.shift()
    if (next === undefined) {
      busyRef.current = false
      timerRef.current = null
      return
    }
    timerRef.current = setTimeout(() => {
      if (mountedRef.current) openShortcut(next)
      pumpQueue()
    }, SHORTCUT_DELAY_MS)
  }, [openShortcut])

  const drain = useCallback(() => {
    if (!mountedRef.current || !initializedRef.current) return
    try {
      const ids = parseShortcutIds(overlay.takePendingShortcutAction())
      if (ids.length === 0) return
      queueRef.current.push(...ids)
      if (!busyRef.current) {
        busyRef.current = true
        pumpQueue()
      }
    } catch {
      // A stale native build without shortcuts must not break the app.
    }
  }, [overlay, pumpQueue])

  useEffect(() => {
    try {
      overlay.setOnShortcutFired(drain)
    } catch {
      return
    }
    return () => {
      try {
        overlay.clearOnShortcutFired()
      } catch {
        // Nothing to clear.
      }
    }
  }, [drain, overlay])

  useEffect(() => {
    if (!state.initialized) return
    drain()
  }, [drain, state.initialized])

  return null
}
