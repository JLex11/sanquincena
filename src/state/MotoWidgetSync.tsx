import { HomeWidget } from 'app-homewidget'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildMotoWidgetSnapshot } from '../domain/motoWidget'
import { afterFirstPaint } from './afterFirstPaint'
import {
  useFinancialState,
  useStateRevision,
  useTodayISO,
  useVehicleSummary,
} from './financialSelectors'
import { useActiveProfileId } from './ProfileStore'

/**
 * Publishes the display snapshot of the moto to the Android home widget.
 * The widget never computes countdowns or amounts on its own: it only renders
 * what `buildMotoWidgetSnapshot` produced from the vehicle summary.
 */
export function MotoWidgetSync() {
  const [widget] = useState(() => new HomeWidget())
  const supported = useMemo(() => {
    try {
      return widget.isSupported()
    } catch {
      return false
    }
  }, [widget])
  const summary = useVehicleSummary()
  const activeProfile = useActiveProfileId()
  const stateRevision = useStateRevision()
  const todayISO = useTodayISO()
  const initialized = useFinancialState().initialized

  // todayISO is a deliberate clock trigger: "Actualizado" refreshes daily
  // even when the displayed amounts did not change.
  const payloadInfo = useMemo(() => {
    if (summary === null) {
      return { json: '', key: 'empty' }
    }
    const snapshot = buildMotoWidgetSnapshot({ summary, todayISO })
    return {
      json: JSON.stringify(snapshot),
      // Content key excludes the "Actualizado hh:mm" stamp: commits that leave
      // every displayed field untouched must not re-cross the bridge.
      key: JSON.stringify({ ...snapshot, updatedAtText: '' }),
    }
  }, [summary, todayISO])

  const publishedOnce = useRef(false)
  const lastPublishedKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!supported) return
    if (activeProfile !== 'personal') return
    // Touch the revision so it stays the explicit "state changed" signal.
    if (stateRevision < 0) return
    const publish = () => {
      const key = initialized ? payloadInfo.key : ''
      if (key === lastPublishedKeyRef.current) return
      try {
        if (initialized && payloadInfo.json !== '') {
          widget.updateMoto(payloadInfo.json)
        } else {
          // No moto registered (or onboarding pending): show the empty state
          // instead of publishing misleading zeros.
          widget.clearMoto()
        }
        lastPublishedKeyRef.current = key
      } catch {
        // A stale native build should never break the UI.
      }
    }
    if (publishedOnce.current) {
      publish()
      return
    }
    return afterFirstPaint(() => {
      publishedOnce.current = true
      publish()
    })
  }, [activeProfile, initialized, payloadInfo, stateRevision, supported, widget])

  return null
}
