import type { AnswerFilter } from '../../domain/chat/query/types'
import type { TimelineFilterParams } from '../../navigation/types'

/**
 * Maps an assistant answer filter to the initial filters of Línea temporal.
 * The timeline has no paid-only switch, so paid filters keep their movement
 * kind and range; registered events map to the existing pending chip, and
 * estimated yields map to their own chip (they have no paid/pending state).
 */
export function answerFilterToTimelineParams(filter: AnswerFilter): TimelineFilterParams {
  const params: TimelineFilterParams = {}

  if (filter.source === 'yield') {
    // Yields are estimates: no paid/pending state exists for them.
    params.initialFilter = 'yield'
  } else if (filter.scope === 'registered') {
    params.initialFilter = 'pending'
    params.initialRecordStatus = 'pending'
  } else if (filter.kind === 'income' || filter.kind === 'expense') {
    params.initialFilter = filter.kind
    if (filter.scope === 'paid') params.initialRecordStatus = 'paid'
  } else if (filter.scope === 'paid') {
    params.initialRecordStatus = 'paid'
  }

  if (filter.category) params.initialCategory = filter.category
  if (filter.search?.trim()) params.initialSearch = filter.search.trim()
  if (filter.pocketId) params.initialPocketId = filter.pocketId

  if (filter.period) {
    params.initialRange = {
      startISO: filter.period.startISO,
      endISO: filter.period.endISO,
    }
    const startMonth = filter.period.startISO.slice(0, 7)
    const endMonth = filter.period.endISO.slice(0, 7)
    if (startMonth === endMonth) params.initialMonthKey = startMonth
  }

  return params
}
