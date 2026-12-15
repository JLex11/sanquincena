import type { TimelineEvent } from '../../domain/types'
import { nextTimelineEvents } from './timelinePreview'

export function planOverview(events: readonly TimelineEvent[], todayISO: string) {
  const pending = events.filter(
    (event) => !event.skipped && !event.paid && event.dateISO >= todayISO,
  )
  // Daily interest changes the estimate but must not crowd scheduled payments out of the preview.
  const scheduled = pending.filter(
    (event) => event.source !== 'yield' && event.scheduledDateISO >= todayISO,
  )
  return {
    upcoming: nextTimelineEvents(scheduled, todayISO, 2),
    hasCashFlow: pending.some((event) => event.kind !== 'transfer' && event.amount !== 0),
  }
}
