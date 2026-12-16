import { HomeWidget } from 'app-homewidget'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildHomeWidgetSnapshot } from '../domain/homeWidget'
import { afterFirstPaint } from './afterFirstPaint'
import {
  useCommitments,
  useFinancialPreferences,
  useFinancialState,
  usePayCycle,
  useProjection,
  useSafeToSpend,
  useStateRevision,
  useTodayISO,
} from './financialSelectors'

/**
 * Publishes the display snapshot of the available money to the Android home
 * widget. The widget never computes the available on its own: it only renders
 * what `safeToSpend` produced.
 */
export function HomeWidgetSync() {
  const [widget] = useState(() => new HomeWidget())
  const supported = useMemo(() => {
    try {
      return widget.isSupported()
    } catch {
      return false
    }
  }, [widget])
  const state = useFinancialState()
  const safe = useSafeToSpend()
  const stateRevision = useStateRevision()
  const todayISO = useTodayISO()
  const preferences = useFinancialPreferences()
  const projection = useProjection()
  const commitments = useCommitments()
  const cycle = usePayCycle()

  // biome-ignore lint/correctness/useExhaustiveDependencies: todayISO is a deliberate clock trigger so "Actualizado" refreshes even when the amounts did not change.
  const payloadInfo = useMemo(() => {
    const snapshot = buildHomeWidgetSnapshot({
      perDay: safe.perDay,
      available: safe.available,
      estimatedCycle: safe.source === 'estimated',
      totalBalance: safe.totalBalance,
      daysUntilNextPayday: safe.daysUntilNextPayday,
      nextPaydayISO: safe.nextPaydayISO,
      status: safe.status,
      hideAmounts: preferences.hideAmountsInNotifications ?? false,
      todayISO,
      points: projection.points,
      commitments,
      goalPocketIds: (state.goals ?? [])
        .filter((goal) => goal.status === 'active')
        .map((goal) => goal.pocketId),
      goalReserved: safe.goalReserved,
      floor: safe.floor,
      committed: safe.committed,
      previousPaydayISO: cycle.previousPaydayISO,
      upcomingPaydaysISO: cycle.upcomingPaydaysISO,
      previousPaydaysISO: cycle.previousPaydaysISO,
    })
    return {
      json: JSON.stringify(snapshot),
      // Content key excludes the "Actualizado hh:mm" stamp: commits that
      // leave every displayed amount untouched must not re-cross the bridge.
      key: JSON.stringify({ ...snapshot, updatedAtText: '' }),
    }
  }, [
    commitments,
    cycle.nextPaydayISO,
    cycle.previousPaydayISO,
    cycle.previousPaydaysISO,
    cycle.upcomingPaydaysISO,
    preferences.hideAmountsInNotifications,
    projection.points,
    safe.committed,
    safe.daysUntilNextPayday,
    safe.floor,
    safe.goalReserved,
    safe.nextPaydayISO,
    safe.perDay,
    safe.available,
    safe.source,
    safe.status,
    safe.totalBalance,
    state.goals,
    todayISO,
  ])

  const initialized = state.initialized
  const publishedOnce = useRef(false)
  const lastPublishedKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!supported) return
    // Touch the revision so it stays the explicit "state changed" signal.
    if (stateRevision < 0) return
    const publish = () => {
      const key = initialized ? payloadInfo.key : ''
      if (key === lastPublishedKeyRef.current) return
      try {
        if (initialized) {
          widget.update(payloadInfo.json)
        } else {
          // Before onboarding there is no real available: show the widget's
          // empty state instead of publishing misleading zeros.
          widget.clear()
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
  }, [initialized, payloadInfo, stateRevision, supported, widget])

  return null
}
