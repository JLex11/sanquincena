import { expenseCategory } from '../../domain/expenseCategory'
import type { PocketId, TimelineEvent } from '../../domain/types'
import type { TimelineFilterParams } from '../../navigation/types'

export type TimelineFilterValue = 'all' | 'income' | 'expense' | 'pending' | 'yield'

export interface TimelineFilterCriteria {
  filter: TimelineFilterValue
  recordStatus?: 'paid' | 'pending'
  overdueBeforeISO?: string
  monthKey?: string
  category?: string
  search?: string
  pocketId?: PocketId
  range?: { startISO: string; endISO: string; scheduled?: boolean }
}

/** Include cleared fields so a merge cannot resurrect an older deep-link filter. */
export function timelineRouteParams(criteria: TimelineFilterCriteria): TimelineFilterParams {
  return {
    initialFilter: criteria.filter,
    initialRecordStatus: criteria.recordStatus,
    initialMonthKey: criteria.monthKey,
    initialCategory: criteria.category,
    initialSearch: criteria.search,
    initialPocketId: criteria.pocketId,
    initialRange: criteria.range,
    initialOverdueBeforeISO: criteria.overdueBeforeISO,
  }
}

function normalizeCategory(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

function matchesKindFilter(event: TimelineEvent, filter: TimelineFilterValue): boolean {
  switch (filter) {
    case 'income':
      return event.kind === 'income'
    case 'expense':
      return event.kind === 'expense'
    case 'yield':
      return event.source === 'yield'
    case 'pending':
      return event.source !== 'yield' && !event.paid && !event.skipped
    default:
      return true
  }
}

/**
 * Pure predicate shared by the timeline screen and the assistant deep links.
 * Criteria combine with AND: type, month, category and inclusive date range.
 */
export function matchesTimelineFilter(
  event: TimelineEvent,
  criteria: TimelineFilterCriteria,
): boolean {
  if (!matchesKindFilter(event, criteria.filter)) {
    return false
  }
  // Overdue payments roll forward to today in the projection.
  if (
    criteria.overdueBeforeISO &&
    (event.scheduledDateISO >= criteria.overdueBeforeISO ||
      !matchesKindFilter(event, 'pending') ||
      event.kind !== 'expense')
  )
    return false

  if (criteria.recordStatus === 'paid' && !event.paid) {
    return false
  }
  if (
    criteria.recordStatus === 'pending' &&
    (event.paid || event.skipped || event.source === 'yield')
  ) {
    return false
  }

  if (criteria.monthKey && event.dateISO.slice(0, 7) !== criteria.monthKey) {
    return false
  }

  const category = criteria.category?.trim()
  if (
    category &&
    normalizeCategory(
      event.kind === 'expense' ? expenseCategory(event.category) : event.category,
    ) !== normalizeCategory(event.kind === 'expense' ? expenseCategory(category) : category)
  ) {
    return false
  }

  const search = criteria.search?.trim()
  if (search) {
    const query = normalizeCategory(search)
    if (query.length > 0) {
      const title = normalizeCategory(event.title)
      if (!title.includes(query)) {
        const tokens = query.split(/\s+/).filter((token) => token.length >= 2)
        if (tokens.length === 0 || !tokens.every((token) => title.includes(token))) {
          return false
        }
      }
    }
  }

  if (criteria.pocketId && event.pocketId !== criteria.pocketId) {
    return false
  }

  if (criteria.range) {
    const { startISO, endISO } = criteria.range
    const dateISO = criteria.range.scheduled ? event.scheduledDateISO : event.dateISO
    if (dateISO < startISO || dateISO > endISO) {
      return false
    }
  }

  return true
}
