import type { MetricAnswerData, ViewAnswerMap } from '../../../../domain/assistantViews'
import { parseQueryPeriod } from '../../../../domain/chat/query/period'
import type { QuerySpec } from '../../../../domain/chat/query/types'

export interface AnswerQuickChip {
  label: string
  patch: Partial<QuerySpec>
}

interface PeriodRange {
  startISO: string
  endISO: string
}

function sameRange(a: PeriodRange | undefined, b: PeriodRange | undefined): boolean {
  return a !== undefined && b !== undefined && a.startISO === b.startISO && a.endISO === b.endISO
}

/**
 * Returns up to two contextual period switch chips that differ from the
 * currently displayed range, keeping the card footer compact.
 */
export function quickPeriodChips(
  current: PeriodRange | undefined,
  todayISO: string | undefined,
): AnswerQuickChip[] {
  if (!todayISO || !current) return []
  const candidates = [
    { label: 'Semana pasada', period: parseQueryPeriod('semana pasada', todayISO, 'past', true) },
    { label: 'Este mes', period: parseQueryPeriod('este mes', todayISO, 'current', true) },
    { label: 'Mes pasado', period: parseQueryPeriod('mes pasado', todayISO, 'past', true) },
  ]
  const chips: AnswerQuickChip[] = []
  for (const item of candidates) {
    if (!item.period || sameRange(current, item.period)) continue
    chips.push({
      label: item.label,
      patch: { period: item.period, compare: undefined, comparePeriod: undefined },
    })
    if (chips.length === 2) break
  }
  return chips
}

export function metricQuickChips(answer: MetricAnswerData, todayISO?: string): AnswerQuickChip[] {
  if (!answer.filter.period || !answer.scope) return []
  const chips: AnswerQuickChip[] = []
  if (answer.filter.category) {
    chips.push({
      label: 'Ver lista',
      patch: { kind: 'events', grouping: 'none', compare: undefined, comparePeriod: undefined },
    })
    chips.push({
      label: 'Por comercio',
      patch: {
        kind: 'breakdown',
        grouping: 'merchant',
        compare: undefined,
        comparePeriod: undefined,
      },
    })
  } else {
    chips.push({
      label: 'Por categoría',
      patch: {
        kind: 'breakdown',
        grouping: 'category',
        compare: undefined,
        comparePeriod: undefined,
      },
    })
  }
  chips.push(...quickPeriodChips(answer.filter.period, todayISO))
  return chips
}

export function breakdownQuickChips(
  answer: ViewAnswerMap['answer.breakdown'],
  todayISO?: string,
): AnswerQuickChip[] {
  const currentPeriod = answer.rows[0]?.filter.period ?? answer.secondary?.rows[0]?.filter.period
  const byMerchant = Boolean(answer.rows[0]?.filter.search && !answer.rows[0]?.filter.category)
  const chips: AnswerQuickChip[] = [
    {
      label: 'Ver lista',
      patch: { kind: 'events', grouping: 'none', compare: undefined, comparePeriod: undefined },
    },
  ]
  if (!answer.alternate) {
    chips.push(
      byMerchant
        ? {
            label: 'Por categoría',
            patch: {
              kind: 'breakdown',
              grouping: 'category',
              compare: undefined,
              comparePeriod: undefined,
            },
          }
        : {
            label: 'Por comercio',
            patch: {
              kind: 'breakdown',
              grouping: 'merchant',
              compare: undefined,
              comparePeriod: undefined,
            },
          },
    )
  }
  chips.push(...quickPeriodChips(currentPeriod, todayISO))
  return chips
}

export function eventsQuickChips(
  answer: ViewAnswerMap['answer.events'],
  todayISO?: string,
): AnswerQuickChip[] {
  if (!answer.filter.period || answer.scope === 'registered') return []
  const chips: AnswerQuickChip[] = [
    {
      label: 'Por categoría',
      patch: {
        kind: 'breakdown',
        grouping: 'category',
        compare: undefined,
        comparePeriod: undefined,
      },
    },
  ]
  chips.push(...quickPeriodChips(answer.filter.period, todayISO))
  return chips
}

export function trendQuickChips(
  answer: ViewAnswerMap['answer.trend'],
  todayISO?: string,
): AnswerQuickChip[] {
  const chips: AnswerQuickChip[] = [
    {
      label: 'Por categoría',
      patch: {
        kind: 'breakdown',
        grouping: 'category',
        compare: undefined,
        comparePeriod: undefined,
      },
    },
  ]
  if (todayISO) {
    const threeMonths = parseQueryPeriod('ultimos 3 meses', todayISO, 'past', true)
    const thisYear = parseQueryPeriod('este ano', todayISO, 'current', true)
    if (threeMonths && answer.months.length !== 3) {
      chips.push({ label: 'Últimos 3 meses', patch: { period: threeMonths } })
    } else if (thisYear) {
      chips.push({ label: 'Este año', patch: { period: thisYear } })
    }
  }
  return chips
}
