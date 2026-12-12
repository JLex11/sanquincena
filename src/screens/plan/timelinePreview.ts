import type { TimelineEvent } from '../../domain/types'

/**
 * The next `count` timeline events from `todayISO` onward, soonest first.
 * Skipped occurrences never preview. The input is the projection's event
 * list (already date-ordered), but the sort keeps the selector honest for
 * any caller; `filter` copies first, so the projection array is not mutated.
 */
export function nextTimelineEvents(
  events: readonly TimelineEvent[],
  todayISO: string,
  count: number,
): TimelineEvent[] {
  if (count <= 0) return []
  return events
    .filter((event) => !event.skipped && event.dateISO >= todayISO)
    .sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0))
    .slice(0, count)
}
