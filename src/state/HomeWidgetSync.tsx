import { HomeWidget } from 'app-homewidget'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildHomeWidgetSnapshot } from '../domain/homeWidget'
import { afterFirstPaint } from './afterFirstPaint'
import { useSafeToSpend, useStateRevision, useTodayISO } from './financialSelectors'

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
  const safe = useSafeToSpend()
  const stateRevision = useStateRevision()
  const todayISO = useTodayISO()

  const payload = useMemo(
    () =>
      JSON.stringify(
        buildHomeWidgetSnapshot({
          perDay: safe.perDay,
          totalBalance: safe.totalBalance,
          daysUntilNextPayday: safe.daysUntilNextPayday,
          nextPaydayISO: safe.nextPaydayISO,
          status: safe.status,
        }),
      ),
    [
      safe.daysUntilNextPayday,
      safe.nextPaydayISO,
      safe.perDay,
      safe.status,
      safe.totalBalance,
      todayISO,
    ],
  )

  const publishedOnce = useRef(false)
  useEffect(() => {
    if (!supported) return
    // Touch the revision so it stays the explicit "state changed" signal.
    if (stateRevision < 0) return
    const publish = () => {
      try {
        widget.update(payload)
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
  }, [payload, stateRevision, supported, widget])

  return null
}