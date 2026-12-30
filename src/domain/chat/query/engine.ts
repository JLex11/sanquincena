import { generateDebtSchedule } from '../../amortization'
import { buildBudgetOverview } from '../../budgets'
import { buildCommitments } from '../../commitments'
import { expenseCategory, UNCATEGORIZED } from '../../expenseCategory'
import { addDaysISO, daysBetweenISO, daysInMonth, formatCOP, formatSpanishDate } from '../../format'
import { resolvePayCycle } from '../../payCycle'
import { calculatePayroll } from '../../payroll/calculate'
import {
  detectSalarySources,
  salaryStartDate,
  selectDetectedSalary,
  sumSalarySources,
} from '../../payroll/detect'
import { buildPayrollInputs } from '../../payroll/resolve'
import { activePockets } from '../../pockets'
import { projectCashFlow } from '../../projection'
import { receivableRemainingAmount } from '../../receivable'
import { computeSafeToSpend, pocketAvailability } from '../../safeToSpend'
import { spendingForecast } from '../../spendingForecast'
import type { Budget, FinancialState, ProjectionResult } from '../../types'
import { normalizeText } from '../normalize'
import {
  availabilityPeriod,
  buildBriefingAnswer,
  buildWhatIfAnswer,
  dailyAllowance,
} from './briefing'
import { comparisonPeriodFor, rangeLabel } from './comparison'
import {
  buildAffordabilityAnswer,
  buildIncomeSplitAnswer,
  buildNetWorthAnswer,
  buildRateComparisonAnswer,
} from './financialInsights'
import { buildGoalAnswer } from './goalAnswer'
import { buildQueryLedger, timelineEventsInRange } from './ledger'
import { parseQueryPeriod, withPayPeriods } from './period'
import { buildToolAnswer } from './toolQuery'
import { buildInboxAnswer, buildReceiptsAnswer } from './triage'
import type {
  AnswerBreakdownAlternate,
  AnswerBreakdownRow,
  AnswerClarifySuggestion,
  AnswerComparisonDriver,
  AnswerEvent,
  AnswerFilter,
  ChatAnswer,
  MetricDetail,
  MetricRow,
  MovementActivity,
  MovementActivityBucket,
  MovementBudgetContext,
  MovementDeltaContext,
  MovementShareContext,
  QueryLedger,
  QueryLedgerEntry,
  QueryPeriod,
  QueryScope,
  QuerySpec,
  TriageSnapshot,
} from './types'
import { isCompoundSize, MAX_COMPOUND_QUERIES } from './types'
import { buildVehicleAnswer } from './vehicleAnswer'

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

const SHORT_MONTH_NAMES_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const

const MAX_BREAKDOWN_ROWS = 5
const MAX_UPCOMING_EVENTS = 10
const MAX_MOVEMENT_EVENTS = 10
const MAX_PROJECTION_POINTS = 30
const MAX_TREND_MONTHS = 120
const DEFAULT_UPCOMING_DAYS = 30
const DEFAULT_TREND_MONTHS = 6

type MovementBucket = 'income' | 'expense'

function finiteOrZero(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function safeSum(values: Iterable<number>): number {
  let total = 0
  for (const value of values) total += finiteOrZero(value)
  return Number.isFinite(total) ? total : 0
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function monthName(dateISO: string): string {
  const month = Number(dateISO.slice(5, 7))
  return MONTH_NAMES_ES[month - 1] ?? 'Mes'
}

function startOfMonth(dateISO: string): string {
  return `${dateISO.slice(0, 7)}-01`
}

function endOfMonth(dateISO: string): string {
  const year = Number(dateISO.slice(0, 4))
  const month = Number(dateISO.slice(5, 7))
  return `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`
}

function monthIndexFromISO(dateISO: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null
  const year = Number(dateISO.slice(0, 4))
  const month = Number(dateISO.slice(5, 7))
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null
  if (year < 1 || year > 9999 || month < 1 || month > 12) return null
  return year * 12 + (month - 1)
}

function monthISOFromIndex(index: number): string {
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  return `${String(year).padStart(4, '0')}-${pad2(month)}`
}

function shortMonthLabel(monthISO: string): string {
  const month = Number(monthISO.slice(5, 7))
  return SHORT_MONTH_NAMES_ES[month - 1] ?? 'Mes'
}

function trendDefaultPeriod(todayISO: string): QueryPeriod {
  const index = monthIndexFromISO(todayISO)
  const startISO =
    index === null
      ? startOfMonth(todayISO)
      : `${monthISOFromIndex(index - (DEFAULT_TREND_MONTHS - 1))}-01`
  return {
    id: 'custom',
    startISO,
    endISO: todayISO,
    label: `Últimos ${DEFAULT_TREND_MONTHS} meses`,
    direction: 'current',
  }
}

/** Every calendar month touched by the range, including zero months. */
function trendMonthList(period: QueryPeriod): Array<{ monthISO: string; label: string }> | null {
  if (period.startISO > period.endISO) return null
  const startIndex = monthIndexFromISO(period.startISO)
  const endIndex = monthIndexFromISO(period.endISO)
  if (startIndex === null || endIndex === null || endIndex < startIndex) return null
  const span = endIndex - startIndex + 1
  if (span > MAX_TREND_MONTHS) return null

  const months: Array<{ monthISO: string; label: string }> = []
  for (let index = startIndex; index <= endIndex; index += 1) {
    const monthISO = monthISOFromIndex(index)
    months.push({ monthISO, label: shortMonthLabel(monthISO) })
  }
  return months
}

function monthToDatePeriod(todayISO: string): QueryPeriod {
  return {
    id: 'this_month',
    startISO: startOfMonth(todayISO),
    endISO: todayISO,
    label: monthName(todayISO),
    direction: 'current',
  }
}

function currentMonthPeriod(todayISO: string): QueryPeriod {
  return {
    id: 'this_month',
    startISO: startOfMonth(todayISO),
    endISO: endOfMonth(todayISO),
    label: monthName(todayISO),
    direction: 'current',
  }
}

function upcomingPeriod(todayISO: string, horizonDays: number): QueryPeriod {
  return {
    id: 'next_30_days',
    startISO: todayISO,
    endISO: addDaysISO(todayISO, Math.max(1, Math.trunc(horizonDays)) - 1),
    label: `Próximos ${Math.max(1, Math.trunc(horizonDays))} días`,
    direction: 'future',
  }
}

/**
 * The period lane owns natural-language parsing. If it is unavailable or
 * cannot resolve a period, the local fallbacks keep the engine usable.
 */
function safeParsePeriod(
  text: string,
  todayISO: string,
  direction: QueryPeriod['direction'],
): QueryPeriod | null {
  try {
    const period = parseQueryPeriod(text, todayISO, direction)
    if (
      period &&
      typeof period.startISO === 'string' &&
      typeof period.endISO === 'string' &&
      typeof period.label === 'string'
    ) {
      return period
    }
  } catch {
    // A parser failure must not break a pure answer.
  }
  return null
}

function lastMonthFallback(todayISO: string): QueryPeriod {
  const year = Number(todayISO.slice(0, 4))
  const month = Number(todayISO.slice(5, 7))
  const previousYear = month === 1 ? year - 1 : year
  const previousMonth = month === 1 ? 12 : month - 1
  return {
    id: 'last_month',
    startISO: `${previousYear}-${pad2(previousMonth)}-01`,
    endISO: `${previousYear}-${pad2(previousMonth)}-${pad2(
      daysInMonth(previousYear, previousMonth),
    )}`,
    label: MONTH_NAMES_ES[previousMonth - 1] ?? 'Mes pasado',
    direction: 'past',
  }
}

function defaultPeriod(spec: QuerySpec, todayISO: string): QueryPeriod {
  if (spec.kind === 'upcoming') {
    const horizon = finiteHorizon(spec.horizonDays)
    return upcomingPeriod(todayISO, horizon)
  }
  if (
    spec.kind === 'movements' ||
    spec.kind === 'breakdown' ||
    spec.kind === 'events' ||
    spec.kind === 'yields'
  ) {
    return monthToDatePeriod(todayISO)
  }
  if (spec.kind === 'projection') {
    if (spec.horizonDays !== undefined) {
      const horizon = finiteHorizon(spec.horizonDays)
      return upcomingPeriod(todayISO, horizon)
    }
    return currentMonthPeriod(todayISO)
  }
  return currentMonthPeriod(todayISO)
}

function finiteHorizon(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_UPCOMING_DAYS
  const horizon = Math.trunc(value)
  return horizon > 0 ? horizon : DEFAULT_UPCOMING_DAYS
}

function resolvePeriod(spec: QuerySpec, state: FinancialState, todayISO: string): QueryPeriod {
  const period = spec.period ?? defaultPeriod(spec, todayISO)
  if (period.id !== 'all_time' || period.startISO >= state.anchorDateISO) return period
  return { ...period, startISO: state.anchorDateISO }
}

function bucketOf(entry: QueryLedgerEntry): MovementBucket {
  if (!entry.isReversal) return entry.kind
  // A reversal carries the opposite sign of the event it undoes, so it must
  // reduce that bucket instead of adding to the opposite one.
  return entry.signedAmount >= 0 ? 'expense' : 'income'
}

function entryMagnitude(entry: QueryLedgerEntry): number {
  return Math.abs(finiteOrZero(entry.signedAmount))
}

function bucketTotal(entries: readonly QueryLedgerEntry[], bucket: MovementBucket): number {
  let total = 0
  for (const entry of entries) {
    if (bucketOf(entry) !== bucket) continue
    const magnitude = entryMagnitude(entry)
    total += entry.isReversal ? -magnitude : magnitude
  }
  return Number.isFinite(total) ? total : 0
}

function netTotal(entries: readonly QueryLedgerEntry[]): number {
  return safeSum(entries.map((entry) => finiteOrZero(entry.signedAmount)))
}

function amountFor(
  entries: readonly QueryLedgerEntry[],
  movementKind: QuerySpec['movementKind'],
): number {
  if (movementKind === 'income' || movementKind === 'expense') {
    return bucketTotal(entries, movementKind)
  }
  return netTotal(entries)
}

function entriesForKind(
  entries: readonly QueryLedgerEntry[],
  movementKind: QuerySpec['movementKind'],
): QueryLedgerEntry[] {
  if (movementKind === 'income' || movementKind === 'expense') {
    return entries.filter((entry) => bucketOf(entry) === movementKind)
  }
  return [...entries]
}

/** Payments that still stand; a payment reversed in the same range is not counted. */
function activeCountRows(entries: readonly QueryLedgerEntry[]): QueryLedgerEntry[] {
  const reversedIds = new Set<string>()
  for (const entry of entries) {
    if (entry.isReversal && entry.reversesId) reversedIds.add(entry.reversesId)
  }
  return entries.filter((entry) => !entry.isReversal && !reversedIds.has(entry.ledgerEntryId ?? ''))
}

function categoryLabel(value: string, kind: MovementBucket): string {
  return kind === 'expense' ? expenseCategory(value) : value.trim() || UNCATEGORIZED
}

function categoryMatches(
  value: string,
  kind: MovementBucket,
  category: string | undefined,
): boolean {
  return (
    !category ||
    categoryLabel(value, kind).toLowerCase() === categoryLabel(category, kind).toLowerCase()
  )
}

function matchesCategory(entry: QueryLedgerEntry, category: string | undefined): boolean {
  return categoryMatches(entry.category, bucketOf(entry), category)
}

function matchesPocket(entry: QueryLedgerEntry, pocketId: QuerySpec['pocketId']): boolean {
  if (!pocketId) return true
  return entry.pocketId === pocketId
}

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length)
  let index = 0
  while (index < limit && a.charCodeAt(index) === b.charCodeAt(index)) {
    index += 1
  }
  return index
}

function damerauLevenshtein(a: string, b: string): number {
  const lenA = a.length
  const lenB = b.length
  if (lenA === 0) return lenB
  if (lenB === 0) return lenA
  const dp: number[][] = Array.from({ length: lenA + 1 }, () => new Array<number>(lenB + 1).fill(0))
  for (let i = 0; i <= lenA; i += 1) dp[i]![0] = i
  for (let j = 0; j <= lenB; j += 1) dp[0]![j] = j
  for (let i = 1; i <= lenA; i += 1) {
    for (let j = 1; j <= lenB; j += 1) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1
      let best = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost)
      if (
        i > 1 &&
        j > 1 &&
        a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
      ) {
        best = Math.min(best, dp[i - 2]![j - 2]! + 1)
      }
      dp[i]![j] = best
    }
  }
  return dp[lenA]![lenB]!
}

function tokenMatchesFuzzy(queryToken: string, targetToken: string): boolean {
  if (targetToken.includes(queryToken)) return true
  if (queryToken.length >= 4 && targetToken.length >= 4 && queryToken.includes(targetToken)) {
    return true
  }
  const minLen = Math.min(queryToken.length, targetToken.length)
  if (minLen < 4) return false
  const maxLen = Math.max(queryToken.length, targetToken.length)
  const prefixLen = commonPrefixLength(queryToken, targetToken)
  if (prefixLen >= 4 && prefixLen / minLen >= 0.75 && maxLen - prefixLen <= 5) {
    return true
  }
  const maxEdits = minLen >= 7 ? 2 : 1
  return (
    Math.abs(queryToken.length - targetToken.length) <= maxEdits &&
    damerauLevenshtein(queryToken, targetToken) <= maxEdits
  )
}

function matchesTextQueryExact(haystack: string, search: string | undefined): boolean {
  const trimmed = search?.trim()
  if (!trimmed) return true
  const query = normalizeText(trimmed).text.trim()
  if (query.length === 0) return true
  const target = normalizeText(haystack).text.trim()
  if (target.includes(query)) return true
  const tokens = query.split(/\s+/).filter((token) => token.length >= 2)
  return tokens.length > 0 && tokens.every((token) => target.includes(token))
}

export function matchesTextQuery(haystack: string, search: string | undefined): boolean {
  if (matchesTextQueryExact(haystack, search)) return true
  const trimmed = search?.trim()
  if (!trimmed) return true
  const query = normalizeText(trimmed).text.trim()
  const target = normalizeText(haystack).text.trim()
  const queryTokens = query.split(/\s+/).filter((token) => token.length >= 2)
  const targetTokens = target.split(/\s+/).filter((token) => token.length >= 2)
  return (
    queryTokens.length > 0 &&
    targetTokens.length > 0 &&
    queryTokens.every((qt) => targetTokens.some((tt) => tokenMatchesFuzzy(qt, tt)))
  )
}

function matchesSearch(entry: QueryLedgerEntry, search: string | undefined): boolean {
  return matchesTextQuery(entry.title, search)
}

function matchesSourceFilter(
  entry: QueryLedgerEntry,
  sourceFilter: QuerySpec['sourceFilter'],
): boolean {
  if (!sourceFilter) return true
  if (sourceFilter === 'debt') return entry.source === 'debt'
  if (sourceFilter === 'recurring') return entry.recurring === true
  return entry.source !== 'debt' && entry.recurring !== true
}

function matchesLedgerFilters(entry: QueryLedgerEntry, spec: QuerySpec): boolean {
  const magnitude = entryMagnitude(entry)
  if (spec.minAmount !== undefined && magnitude < spec.minAmount) return false
  if (spec.maxAmount !== undefined && magnitude > spec.maxAmount) return false
  if (
    spec.excludeCategory &&
    categoryMatches(entry.category, bucketOf(entry), spec.excludeCategory)
  ) {
    return false
  }
  return (
    matchesCategory(entry, spec.category) &&
    matchesPocket(entry, spec.pocketId) &&
    matchesSearch(entry, spec.search) &&
    matchesSourceFilter(entry, spec.sourceFilter)
  )
}

function withSearchSuffix(base: string, search: string | undefined): string {
  const trimmed = search?.trim()
  return trimmed ? `${base} · ${trimmed}` : base
}

function contextualTitle(
  base: string,
  spec: QuerySpec,
  state: FinancialState,
  movementKind?: MovementBucket,
): string {
  const parts: string[] = [base]
  if (spec.category) {
    parts.push(categoryLabel(spec.category, movementKind ?? 'expense'))
  }
  const trimmedSearch = spec.search?.trim()
  if (trimmedSearch) {
    parts.push(trimmedSearch)
  } else if (!spec.category && spec.pocketId) {
    const pocket = state.pockets.find((item) => item.id === spec.pocketId)
    if (pocket?.name) parts.push(pocket.name)
  }
  return parts.join(' · ')
}

function buildActiveFilterChips(
  spec: QuerySpec,
  state: FinancialState,
  movementKind?: MovementBucket,
): string[] {
  const chips: string[] = []
  if (spec.pocketId && (spec.category || spec.search?.trim())) {
    const pocket = state.pockets.find((item) => item.id === spec.pocketId)
    if (pocket?.name) {
      chips.push(`${movementKind === 'income' ? 'En' : 'Desde'} ${pocket.name}`)
    }
  }
  if (spec.sourceFilter === 'recurring') chips.push('Solo fijos')
  else if (spec.sourceFilter === 'once') chips.push('Solo puntuales')
  else if (spec.sourceFilter === 'debt') chips.push('Solo deudas')
  if (spec.excludeCategory) {
    chips.push(`Sin ${categoryLabel(spec.excludeCategory, movementKind ?? 'expense')}`)
  }
  if (spec.minAmount !== undefined) {
    chips.push(`≥ ${formatCOP(spec.minAmount, { compact: true })}`)
  }
  if (spec.maxAmount !== undefined) {
    chips.push(`≤ ${formatCOP(spec.maxAmount, { compact: true })}`)
  }
  return chips
}

function buildMovementActivity(
  rows: readonly QueryLedgerEntry[],
  period: QueryPeriod,
  movementKind: MovementBucket,
): MovementActivity | undefined {
  const relevant = rows.filter((entry) => bucketOf(entry) === movementKind)
  if (period.startISO >= period.endISO || relevant.length === 0) return undefined

  const spanDays = daysBetweenISO(period.startISO, period.endISO) + 1
  let granularity: MovementActivity['granularity']
  const slots: Array<{
    key: string
    label: string
    fullLabel: string
    startISO: string
    endISO: string
  }> = []

  if (spanDays <= 14) {
    granularity = 'day'
    for (let cursor = period.startISO; cursor <= period.endISO; cursor = addDaysISO(cursor, 1)) {
      slots.push({
        key: cursor,
        label: String(Number(cursor.slice(8, 10))),
        fullLabel: formatSpanishDate(cursor, 'medium'),
        startISO: cursor,
        endISO: cursor,
      })
    }
  } else if (spanDays <= 62) {
    granularity = 'week'
    let cursor = period.startISO
    let weekNumber = 1
    while (cursor <= period.endISO) {
      const candidateEnd = addDaysISO(cursor, 6)
      let sliceEnd = candidateEnd
      if (sliceEnd > period.endISO) sliceEnd = period.endISO
      slots.push({
        key: `w${weekNumber}-${cursor}`,
        label: `Sem ${weekNumber}`,
        fullLabel: rangeLabel(cursor, sliceEnd, period.endISO),
        startISO: cursor,
        endISO: sliceEnd,
      })
      cursor = addDaysISO(sliceEnd, 1)
      weekNumber += 1
    }
  } else {
    granularity = 'month'
    const months = trendMonthList(period)
    if (!months || months.length < 2 || months.length > 12) return undefined
    for (const slot of months) {
      const rawStart = `${slot.monthISO}-01`
      const rawEnd = endOfMonth(rawStart)
      let startISO = rawStart
      if (startISO < period.startISO) startISO = period.startISO
      let endISO = rawEnd
      if (endISO > period.endISO) endISO = period.endISO
      const monthIdx = Number(slot.monthISO.slice(5, 7)) - 1
      const monthNameLabel = MONTH_NAMES_ES[monthIdx] ?? slot.label
      slots.push({
        key: slot.monthISO,
        label: slot.label,
        fullLabel: `${monthNameLabel} ${slot.monthISO.slice(0, 4)}`,
        startISO,
        endISO,
      })
    }
  }

  if (slots.length < 2) return undefined

  const buckets: MovementActivityBucket[] = slots.map((slot) => {
    let rawTotal = 0
    let count = 0
    let topEntry: QueryLedgerEntry | undefined
    let topAmount = -1
    for (const entry of relevant) {
      if (entry.dateISO < slot.startISO || entry.dateISO > slot.endISO) continue
      const magnitude = entryMagnitude(entry)
      rawTotal += entry.isReversal ? -magnitude : magnitude
      if (!entry.isReversal) {
        count += 1
        if (magnitude > topAmount) {
          topAmount = magnitude
          topEntry = entry
        }
      }
    }
    const bucket: MovementActivityBucket = {
      key: slot.key,
      label: slot.label,
      fullLabel: slot.fullLabel,
      amount: Math.max(0, rawTotal),
      count,
      startISO: slot.startISO,
      endISO: slot.endISO,
    }
    if (topEntry?.title) bucket.topTitle = topEntry.title
    return bucket
  })

  if (buckets.every((bucket) => bucket.amount <= 0)) return undefined
  return { granularity, buckets }
}

function baseFilter(
  spec: QuerySpec,
  period: QueryPeriod,
  scope: QueryScope,
  movementKind: QuerySpec['movementKind'],
): AnswerFilter {
  const filter: AnswerFilter = {
    period: { startISO: period.startISO, endISO: period.endISO },
    scope,
  }
  if (movementKind === 'income' || movementKind === 'expense') filter.kind = movementKind
  if (spec.category)
    filter.category = movementKind === 'expense' ? expenseCategory(spec.category) : spec.category
  const trimmedSearch = spec.search?.trim()
  if (trimmedSearch) filter.search = trimmedSearch
  if (spec.pocketId) filter.pocketId = spec.pocketId
  if (scope === 'paid') filter.source = 'ledger'
  return filter
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

function movementCaption(count: number, scope: 'paid' | 'registered'): string {
  const noun = count === 1 ? 'movimiento' : 'movimientos'
  const adjective =
    scope === 'paid'
      ? count === 1
        ? 'pagado'
        : 'pagados'
      : count === 1
        ? 'registrado'
        : 'registrados'
  return `${count} ${noun} ${adjective}`
}

function movementNoun(movementKind: QuerySpec['movementKind']): string {
  if (movementKind === 'income') return 'ingresos'
  if (movementKind === 'expense') return 'gastos'
  return 'movimientos'
}

function omissionsFootnote(omissions: QueryLedger['omissions']): string | undefined {
  const parts: string[] = []
  if (omissions.transfers > 0) parts.push('transferencias')
  if (omissions.yields > 0) parts.push('rendimientos')
  if (parts.length === 0) return undefined
  if (parts.length === 1) return `No incluye ${parts[0]}`
  return `No incluye ${parts[0]} ni ${parts[1]}`
}

function mergeOmissions(
  left: QueryLedger['omissions'] | undefined,
  right: QueryLedger['omissions'] | undefined,
): QueryLedger['omissions'] {
  return {
    transfers: (left?.transfers ?? 0) + (right?.transfers ?? 0),
    yields: (left?.yields ?? 0) + (right?.yields ?? 0),
    estimatedDates: (left?.estimatedDates ?? 0) + (right?.estimatedDates ?? 0),
    unknownAmounts: (left?.unknownAmounts ?? 0) + (right?.unknownAmounts ?? 0),
  }
}

function movementSuggestions(
  todayISO: string,
  period: QueryPeriod,
  scope: QueryScope,
): AnswerClarifySuggestion[] {
  const suggestions: AnswerClarifySuggestion[] = [
    scope === 'all'
      ? { label: 'Ver solo pagados', patch: { scope: 'paid' } }
      : { label: 'Incluir pendientes', patch: { scope: 'all' } },
  ]
  if (period.id === 'this_semimonth' || period.id === 'last_semimonth') {
    const previous = period.id === 'this_semimonth'
    const target = safeParsePeriod(
      previous ? 'quincena anterior' : 'esta quincena',
      todayISO,
      'past',
    )
    if (target)
      suggestions.push({
        label: previous ? 'Período anterior' : 'Período actual',
        patch: { period: target },
      })
    return suggestions
  }
  if (period.id === 'last_month' || period.id === 'last_week') {
    suggestions.push({ label: 'Este mes', patch: { period: monthToDatePeriod(todayISO) } })
    if (period.id === 'last_month') return suggestions
  }
  suggestions.push({
    label: 'El mes pasado',
    patch: {
      period: safeParsePeriod('el mes pasado', todayISO, 'past') ?? lastMonthFallback(todayISO),
    },
  })
  return suggestions
}

/** Natural Spanish suffix for empty-state bodies. */
function periodSuffix(label: string): string {
  switch (label) {
    case 'Hoy':
      return 'hoy'
    case 'Ayer':
      return 'ayer'
    case 'Esta semana':
      return 'esta semana'
    case 'Semana pasada':
      return 'la semana pasada'
    case 'Este mes':
      return 'este mes'
    case 'Mes pasado':
      return 'el mes pasado'
    case 'Este año':
      return 'este año'
    case 'Año pasado':
      return 'el año pasado'
    default:
      return `en ${label}`
  }
}

function noRowsBody(
  scope: QueryScope,
  movementKind: QuerySpec['movementKind'],
  label: string,
): string {
  const suffix = periodSuffix(label)
  if (scope === 'paid') {
    return `No hay ${movementNoun(movementKind)} pagados ${suffix}.`
  }
  if (scope === 'registered') {
    return `No hay movimientos registrados ${suffix}.`
  }
  return `No hay ${movementNoun(movementKind)} pagados ni registrados ${suffix}.`
}

interface ClosedPeriodRegisteredScan {
  /** True when the passed projection holds a registered entry for this closed period. */
  applicable: boolean
  omissions: QueryLedger['omissions']
}

/**
 * For a completely closed period (endISO before today) with scope 'paid', the
 * registered series can only contribute overdue entries. Scanning the already
 * computed projection for those (plus the omission counters buildRegistered
 * would report) lets the caller skip a second projection when none apply.
 */
function scanRegisteredInClosedPeriod(
  projection: ProjectionResult,
  period: QueryPeriod,
  spec: QuerySpec,
  todayISO: string,
  bucket: MovementBucket | undefined,
): ClosedPeriodRegisteredScan {
  const omissions: QueryLedger['omissions'] = {
    transfers: 0,
    yields: 0,
    estimatedDates: 0,
    unknownAmounts: 0,
  }
  let applicable = false
  for (const event of timelineEventsInRange(projection, period.startISO, period.endISO)) {
    const scheduledISO = event.scheduledDateISO
    if (event.source === 'transfer') {
      omissions.transfers += 1
      continue
    }
    if (event.source === 'yield') {
      omissions.yields += 1
      continue
    }
    if (
      event.source === 'card_purchase' ||
      event.source === 'scenario' ||
      event.source === 'receivable'
    )
      continue
    if (event.skipped || event.paid) continue
    if (event.source === 'debt' && scheduledISO < todayISO) continue
    if (event.historicalAmountUnknown) {
      omissions.unknownAmounts += 1
      continue
    }
    if (!categoryMatches(event.category, event.amount >= 0 ? 'income' : 'expense', spec.category))
      continue
    if (spec.pocketId && event.pocketId !== spec.pocketId) continue
    if (bucket && (event.amount >= 0 ? 'income' : 'expense') !== bucket) continue
    applicable = true
  }
  return { applicable, omissions }
}

/** Savings are transfers into goal-linked (or savings-named) pockets, read from the ledger. */
function buildSavings(spec: QuerySpec, state: FinancialState, todayISO: string): ChatAnswer {
  const period = resolvePeriod(spec, state, todayISO)
  const savingsPocketIds = new Set<string>()
  for (const goal of state.goals ?? []) {
    if (goal.status !== 'archived') savingsPocketIds.add(goal.pocketId)
  }
  for (const pocket of state.pockets) {
    const normalizedName = pocket.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
    if (normalizedName.includes('ahorro') || normalizedName.includes('meta')) {
      savingsPocketIds.add(pocket.id)
    }
  }

  let total = 0
  let count = 0
  for (const entry of state.ledger ?? []) {
    if (entry.kind !== 'pocket_transfer') continue
    if (entry.effectiveDateISO < period.startISO || entry.effectiveDateISO > period.endISO) {
      continue
    }
    let moved = 0
    for (const [pocketId, delta] of Object.entries(entry.pocketDeltas ?? {})) {
      if (savingsPocketIds.has(pocketId) && delta > 0) moved += delta
    }
    if (moved > 0) {
      total += moved
      count += 1
    }
  }

  if (count === 0) {
    return {
      kind: 'clarify',
      title: 'Sin ahorro en el período',
      body: periodSuffixBody(period.label),
      suggestions: [],
    }
  }

  return {
    kind: 'metric',
    title: 'Ahorro',
    overline: period.label + ' · Transferencias a metas',
    amount: total,
    caption: plural(count, 'transferencia a ahorro', 'transferencias a ahorro'),
    filter: { period: { startISO: period.startISO, endISO: period.endISO }, source: 'ledger' },
  }
}

function periodSuffixBody(label: string): string {
  return 'No hay transferencias a bolsillos de ahorro en ' + label + '.'
}
function buildMovements(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  budgets?: readonly Budget[],
  includeContext = true,
): ChatAnswer {
  const period = resolvePeriod(spec, state, todayISO)
  const scope = spec.scope ?? 'paid'
  const movementKind = spec.movementKind

  if (spec.measure === 'savings') return buildSavings(spec, state, todayISO)

  // A bare "movimientos" question with no direction would silently net
  // income against expenses and can surface a misleading negative figure.
  // Ask instead, unless the user explicitly requested the net.
  if (movementKind === undefined && spec.explicitNet !== true) {
    return {
      kind: 'clarify',
      title: '¿Gastos o ingresos?',
      body: 'Puedo mostrarte los gastos o los ingresos del período por separado. El neto los resta y puede dar negativo.',
      suggestions: [
        { label: 'Gastos', patch: { movementKind: 'expense' } },
        { label: 'Ingresos', patch: { movementKind: 'income' } },
        { label: 'Ver neto', patch: { explicitNet: true } },
      ],
    }
  }

  const paidLedger =
    scope === 'registered'
      ? undefined
      : buildQueryLedger(state, period.startISO, period.endISO, 'paid', todayISO)
  let skippedRegisteredOmissions: QueryLedger['omissions'] | undefined
  let registeredLedger: QueryLedger | undefined
  if (!(scope === 'paid' && movementKind === 'income')) {
    if (scope === 'paid' && period.endISO < todayISO) {
      const scan = scanRegisteredInClosedPeriod(
        projection,
        period,
        spec,
        todayISO,
        movementKind === 'expense' ? 'expense' : undefined,
      )
      if (scan.applicable) {
        registeredLedger = buildQueryLedger(
          state,
          period.startISO,
          period.endISO,
          'registered',
          todayISO,
          projection,
        )
      } else {
        skippedRegisteredOmissions = scan.omissions
      }
    } else {
      registeredLedger = buildQueryLedger(
        state,
        period.startISO,
        period.endISO,
        'registered',
        todayISO,
        projection,
      )
    }
  }

  const paidEntries = (paidLedger?.entries ?? []).filter((entry) =>
    matchesLedgerFilters(entry, spec),
  )
  const registeredEntries = (registeredLedger?.entries ?? []).filter((entry) =>
    matchesLedgerFilters(entry, spec),
  )

  const paidRows = entriesForKind(paidEntries, movementKind)
  const registeredRows = entriesForKind(registeredEntries, movementKind)
  const paidCountRows = activeCountRows(paidRows)
  const registeredCountRows = activeCountRows(registeredRows)
  const primaryRows = scope === 'registered' ? registeredRows : paidRows
  const primaryCountRows = scope === 'registered' ? registeredCountRows : paidCountRows
  const primaryAmount = amountFor(primaryRows, movementKind)
  const anyActive = paidCountRows.length + registeredCountRows.length > 0
  const anyAmount =
    amountFor(paidRows, movementKind) !== 0 || amountFor(registeredRows, movementKind) !== 0
  const shouldClarify =
    scope === 'all' ? !anyActive && !anyAmount : !anyActive && primaryAmount === 0
  if (shouldClarify) {
    return {
      kind: 'clarify',
      title: withSearchSuffix('Sin movimientos', spec.search),
      body: noRowsBody(scope, movementKind, period.label),
      suggestions: movementSuggestions(todayISO, period, scope),
    }
  }

  let caption = movementCaption(
    primaryCountRows.length,
    scope === 'registered' ? 'registered' : 'paid',
  )
  let title = contextualTitle(
    movementKind === 'income' ? 'Ingresos' : movementKind === 'expense' ? 'Gastos' : 'Movimientos',
    spec,
    state,
    movementKind,
  )
  let amount = primaryAmount
  const scopeLabel =
    scope === 'paid' ? 'Pagado' : scope === 'registered' ? 'Registrado' : 'Pagado + registrado'

  let secondary: { label: string; amount: number; caption?: string } | undefined
  if (spec.measure === 'average_daily') {
    const days = Math.max(1, daysBetweenISO(period.startISO, period.endISO) + 1)
    amount = Math.round(primaryAmount / days)
    title = 'Promedio diario'
    caption = days + ' días · ' + period.label
    secondary = {
      label: 'Total del período',
      amount: primaryAmount,
      caption: plural(primaryCountRows.length, 'movimiento', 'movimientos'),
    }
  } else if (spec.measure === 'largest_expense') {
    title = 'Gasto más grande'
    let largest: QueryLedgerEntry | undefined
    for (const entry of activeCountRows(entriesForKind(primaryRows, 'expense'))) {
      if (largest === undefined || entryMagnitude(entry) > entryMagnitude(largest)) {
        largest = entry
      }
    }
    if (largest !== undefined) {
      amount = entryMagnitude(largest)
      caption =
        largest.title +
        ' · ' +
        formatSpanishDate(largest.dateISO, 'short') +
        ' · ' +
        expenseCategory(largest.category)
    }
  }
  if (spec.measure === undefined && scope === 'paid' && movementKind !== 'income') {
    const pendingExpenses = registeredEntries.filter((entry) => bucketOf(entry) === 'expense')
    if (pendingExpenses.length > 0) {
      secondary = {
        label: 'Registrado sin pagar',
        amount: bucketTotal(pendingExpenses, 'expense'),
        caption: plural(pendingExpenses.length, 'movimiento', 'movimientos'),
      }
    }
  } else if (spec.measure === undefined && scope === 'all' && registeredRows.length > 0) {
    secondary = {
      label: 'Registrado',
      amount: amountFor(registeredRows, movementKind),
      caption: plural(registeredRows.length, 'movimiento', 'movimientos'),
    }
  }

  const footnote = omissionsFootnote(
    mergeOmissions(
      paidLedger?.omissions,
      registeredLedger?.omissions ?? skippedRegisteredOmissions,
    ),
  )

  const answer: ChatAnswer = {
    kind: 'metric',
    title,
    overline: `${period.label} · ${scopeLabel}`,
    amount,
    caption,
    filter: baseFilter(spec, period, scope, movementKind),
    scope,
  }
  if (movementKind && !spec.measure) {
    let rows: MetricRow[] = []
    let rowsHeading: string | undefined
    let rowsShowShares: boolean | undefined

    const trimmedSearch = spec.search?.trim()
    if (!spec.category && !trimmedSearch) {
      const grouped = groupLedgerByCategory(primaryRows, spec, movementKind)
      // A refund can make a category negative. Don't show a partial positive breakdown.
      if (grouped && grouped.total === amount) {
        rows = grouped.rows.map((row, index) => {
          const item: MetricRow = { label: row.label, amount: row.amount }
          if (index < MAX_BREAKDOWN_ROWS) {
            item.filter = { ...answer.filter, category: row.label }
          } else {
            item.filter = { ...answer.filter }
          }
          return item
        })
        rowsHeading = 'Por categoría'
        rowsShowShares = true
      }
    } else if (spec.category && !trimmedSearch) {
      const grouped = groupLedgerByMerchant(primaryRows, spec, movementKind)
      if (grouped && grouped.total === amount) {
        rows = grouped.rows.map((row, index) => {
          const item: MetricRow = { label: row.label, amount: row.amount }
          if (index < MAX_BREAKDOWN_ROWS) {
            item.filter = { ...answer.filter, search: row.label }
          } else {
            item.filter = { ...answer.filter }
          }
          return item
        })
        rowsHeading = 'Por comercio'
        rowsShowShares = true
      }
    } else if (trimmedSearch) {
      const recent = [...primaryCountRows]
        .sort((a, b) => {
          const byDate = b.dateISO.localeCompare(a.dateISO)
          return byDate !== 0 ? byDate : b.key.localeCompare(a.key)
        })
        .slice(0, MAX_BREAKDOWN_ROWS)
      if (recent.length > 0) {
        rows = recent.map((entry) => ({
          id: entry.key,
          label: entry.title,
          caption: formatSpanishDate(entry.dateISO, 'short'),
          amount: entryMagnitude(entry),
        }))
        rowsHeading = 'Movimientos recientes'
        rowsShowShares = false
      }
    }

    const filterChips = buildActiveFilterChips(spec, state, movementKind)
    const hasNarrowingFilter = Boolean(
      spec.category ||
        trimmedSearch ||
        spec.pocketId ||
        spec.sourceFilter ||
        spec.minAmount !== undefined ||
        spec.maxAmount !== undefined ||
        spec.excludeCategory,
    )

    let shareOfTotal: MovementShareContext | undefined
    if (hasNarrowingFilter && amount > 0) {
      const baseEntries =
        (scope === 'registered' ? registeredLedger?.entries : paidLedger?.entries) ?? []
      const unfilteredTotal = amountFor(entriesForKind(baseEntries, movementKind), movementKind)
      if (unfilteredTotal > amount) {
        shareOfTotal = {
          percent: Math.max(1, Math.round((amount / unfilteredTotal) * 100)),
          totalAmount: unfilteredTotal,
          label: movementKind === 'income' ? 'de tus ingresos' : 'de tus gastos',
        }
      }
    }

    const averagePerMovement =
      primaryCountRows.length >= 2 && amount > 0
        ? Math.round(amount / primaryCountRows.length)
        : undefined

    let previousDelta: MovementDeltaContext | undefined
    if (includeContext && period.id !== 'all_time') {
      const prev = comparisonPeriodFor(period, todayISO, 'previous_period')
      if (prev) {
        const prevLedger = buildQueryLedger(
          state,
          prev.startISO,
          prev.endISO,
          scope === 'registered' ? 'registered' : 'paid',
          todayISO,
          projection,
        )
        const prevFiltered = prevLedger.entries.filter((entry) => matchesLedgerFilters(entry, spec))
        const prevAmount = amountFor(entriesForKind(prevFiltered, movementKind), movementKind)
        if (prevAmount > 0) {
          const delta = amount - prevAmount
          previousDelta = {
            amount: delta,
            percent: Math.round((delta / prevAmount) * 100),
            previousLabel: rangeLabel(prev.startISO, prev.endISO, todayISO) || prev.label,
            direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'equal',
          }
        }
      }
    }

    let budget: MovementBudgetContext | undefined
    if (
      movementKind === 'expense' &&
      spec.category &&
      budgets &&
      budgets.length > 0 &&
      (period.id === 'this_month' || period.id === 'this_semimonth')
    ) {
      const overview = buildBudgetOverview(state, budgets, todayISO)
      const target = normalizeText(expenseCategory(spec.category)).text
      const item = overview.items.find(
        (entry) =>
          normalizeText(expenseCategory(entry.category)).text === target ||
          normalizeText(entry.category).text === target,
      )
      if (item) {
        const ratio = item.limit > 0 ? item.spent / item.limit : item.spent > 0 ? 1 : 0
        budget = {
          limit: item.limit,
          spent: item.spent,
          remaining: item.remaining,
          ratio,
          status: item.over ? 'exceeded' : ratio >= 0.85 ? 'warning' : 'ok',
        }
      }
    }

    const activity = buildMovementActivity(primaryRows, period, movementKind)

    const hasEnrichment =
      rows.length > 0 ||
      filterChips.length > 0 ||
      shareOfTotal !== undefined ||
      previousDelta !== undefined ||
      averagePerMovement !== undefined ||
      budget !== undefined ||
      activity !== undefined

    if (hasEnrichment) {
      const detail: Extract<MetricDetail, { kind: 'movements' }> = {
        kind: 'movements',
        periodLabel: period.label,
        rows,
      }
      if (rowsHeading !== undefined) detail.rowsHeading = rowsHeading
      if (rowsShowShares !== undefined) detail.rowsShowShares = rowsShowShares
      if (filterChips.length > 0) detail.filterChips = filterChips
      if (shareOfTotal !== undefined) detail.shareOfTotal = shareOfTotal
      if (previousDelta !== undefined) detail.previousDelta = previousDelta
      if (averagePerMovement !== undefined) detail.averagePerMovement = averagePerMovement
      if (budget !== undefined) detail.budget = budget
      if (activity !== undefined) detail.activity = activity
      answer.detail = detail
    }
  }
  if (secondary) answer.secondary = secondary
  if (footnote) answer.footnote = footnote
  return answer
}

/**
 * Movement events for a period. Paid reads the ledger; registered reads the
 * projection. Scope 'all' keeps the paid series only and notes it, matching
 * the trend policy: never sum paid and registered together.
 */
function buildMovementEvents(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const period = resolvePeriod(spec, state, todayISO)
  const scope = spec.scope ?? 'paid'
  const movementKind: MovementBucket = spec.movementKind === 'income' ? 'income' : 'expense'
  const dataScope: 'paid' | 'registered' = scope === 'registered' ? 'registered' : 'paid'
  const ledger = buildQueryLedger(
    state,
    period.startISO,
    period.endISO,
    dataScope,
    todayISO,
    projection,
  )

  const rows = ledger.entries
    .filter((entry) => matchesLedgerFilters(entry, spec))
    .filter((entry) => bucketOf(entry) === movementKind)

  // Reversals are corrections, not movements: drop the reversal and the row it
  // undoes, so the list and the total agree.
  const activeRows = activeCountRows(rows)

  if (activeRows.length === 0) {
    return {
      kind: 'clarify',
      title: withSearchSuffix('Sin movimientos', spec.search),
      // The list would show the paid series even when the requested scope was
      // 'all', so the empty copy must describe that same series.
      body: noRowsBody(dataScope, movementKind, period.label),
      suggestions: movementSuggestions(todayISO, period, scope),
    }
  }

  const sorted = [...activeRows].sort((a, b) => {
    if (spec.sortBy === 'amount') {
      const byAmount = entryMagnitude(b) - entryMagnitude(a)
      if (byAmount !== 0) return byAmount
      const byDate = b.dateISO.localeCompare(a.dateISO)
      return byDate !== 0 ? byDate : a.key.localeCompare(b.key)
    }
    const byDate = a.dateISO.localeCompare(b.dateISO)
    const order = byDate !== 0 ? byDate : a.key.localeCompare(b.key)
    return period.direction === 'future' ? order : -order
  })

  const maxRows =
    spec.limit !== undefined
      ? Math.max(1, Math.min(MAX_MOVEMENT_EVENTS, Math.floor(spec.limit)))
      : MAX_MOVEMENT_EVENTS
  const sliced = sorted.slice(0, maxRows)

  const events: AnswerEvent[] = sliced.map((entry) => {
    const event: AnswerEvent = {
      key: entry.key,
      dateISO: entry.dateISO,
      title: entry.title,
      category: categoryLabel(entry.category, bucketOf(entry)),
      amount: entryMagnitude(entry),
      kind: bucketOf(entry),
      source: dataScope === 'paid' ? 'ledger' : 'rule',
      recordStatus: entry.recordStatus,
      unknownAmount: entry.unknownAmount,
    }
    if (entry.pocketId) event.pocketId = entry.pocketId
    if (entry.scheduledDateISO) event.scheduledDateISO = entry.scheduledDateISO
    if (entry.estimatedDate) event.estimatedDate = true
    if (entry.recordStatus === 'pending' && entry.overdue === true) event.overdue = true
    return event
  })

  const title = contextualTitle(
    spec.movementKind === 'income'
      ? 'Ingresos'
      : spec.movementKind === 'expense'
        ? 'Gastos'
        : 'Movimientos',
    spec,
    state,
    movementKind,
  )

  const totalRows = spec.limit !== undefined ? sliced : sorted
  const filterChips = buildActiveFilterChips(spec, state, movementKind)
  if (spec.limit !== undefined) filterChips.unshift(`Top ${maxRows}`)
  const answer: Extract<ChatAnswer, { kind: 'events' }> = {
    kind: 'events',
    title,
    periodLabel: period.label,
    events,
    total: safeSum(totalRows.map((entry) => entryMagnitude(entry))),
    hasMore: sorted.length > maxRows,
    filter: baseFilter(spec, period, dataScope, movementKind),
    scope: dataScope,
  }
  if (filterChips.length > 0) answer.filterChips = filterChips
  if (spec.sortBy === 'amount') answer.sortedByAmount = true
  if (scope === 'all') answer.footnote = 'Solo pagado; el registrado no está incluido.'
  return answer
}

function breakdownClarify(
  scope: QueryScope,
  movementKind: QuerySpec['movementKind'],
  period: QueryPeriod,
  todayISO: string,
): ChatAnswer {
  return {
    kind: 'clarify',
    title: 'Sin desglose',
    body: noRowsBody(scope, movementKind, period.label),
    suggestions: movementSuggestions(todayISO, period, scope),
  }
}

interface GroupedBreakdown {
  rows: Array<{ label: string; amount: number; count: number }>
  total: number
  categoryCount: number
}

function rawPositiveTotals(
  entries: readonly QueryLedgerEntry[],
  spec: QuerySpec,
  movementKind: MovementBucket,
  byMerchant: boolean,
): Map<string, { label: string; amount: number }> {
  const grouped = new Map<string, { label: string; amount: number }>()
  for (const entry of entries) {
    if (bucketOf(entry) !== movementKind) continue
    if (!matchesLedgerFilters(entry, spec)) continue
    const display = byMerchant
      ? entry.title.trim() || 'Sin nombre'
      : categoryLabel(entry.category, movementKind)
    const key = byMerchant ? normalizeText(display).text.trim() || display.toLowerCase() : display
    const magnitude = entryMagnitude(entry)
    const delta = entry.isReversal ? -magnitude : magnitude
    const previous = grouped.get(key)
    if (previous) previous.amount += delta
    else grouped.set(key, { label: display, amount: delta })
  }
  const positive = new Map<string, { label: string; amount: number }>()
  for (const [key, row] of grouped) {
    const amount = finiteOrZero(row.amount)
    if (amount > 0) positive.set(key, { label: row.label, amount })
  }
  return positive
}

/** Single grouping pass shared by paid, registered and split breakdowns. */
function groupLedgerByCategory(
  entries: readonly QueryLedgerEntry[],
  spec: QuerySpec,
  movementKind: MovementBucket,
): GroupedBreakdown | null {
  const grouped = new Map<string, { amount: number; count: number }>()
  for (const entry of entries) {
    if (bucketOf(entry) !== movementKind) continue
    if (!matchesLedgerFilters(entry, spec)) continue
    const category = categoryLabel(entry.category, movementKind)
    const magnitude = entryMagnitude(entry)
    const previous = grouped.get(category) ?? { amount: 0, count: 0 }
    previous.amount += entry.isReversal ? -magnitude : magnitude
    if (!entry.isReversal) previous.count += 1
    grouped.set(category, previous)
  }

  const categories = [...grouped.entries()]
    .map(([label, row]) => ({ label, amount: finiteOrZero(row.amount), count: row.count }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'es'))

  if (categories.length === 0) return null

  const top = categories.slice(0, MAX_BREAKDOWN_ROWS)
  const rest = categories.slice(MAX_BREAKDOWN_ROWS)
  const rows = top.map((row) => ({ ...row }))
  if (rest.length > 0) {
    rows.push({
      label: top.some((row) => row.label === 'Otros') ? 'Más categorías' : 'Otros',
      amount: safeSum(rest.map((row) => row.amount)),
      count: safeSum(rest.map((row) => row.count)),
    })
  }
  return {
    rows,
    total: safeSum(rows.map((row) => row.amount)),
    categoryCount: categories.length,
  }
}

function groupLedgerByMerchant(
  entries: readonly QueryLedgerEntry[],
  spec: QuerySpec,
  movementKind: MovementBucket,
): GroupedBreakdown | null {
  const grouped = new Map<string, { label: string; amount: number; count: number }>()
  for (const entry of entries) {
    if (bucketOf(entry) !== movementKind) continue
    if (!matchesLedgerFilters(entry, spec)) continue
    const display = entry.title.trim() || 'Sin nombre'
    const key = normalizeText(display).text.trim() || display.toLowerCase()
    const magnitude = entryMagnitude(entry)
    const previous = grouped.get(key)
    const delta = entry.isReversal ? -magnitude : magnitude
    if (previous) {
      previous.amount += delta
      if (!entry.isReversal) previous.count += 1
    } else {
      grouped.set(key, { label: display, amount: delta, count: entry.isReversal ? 0 : 1 })
    }
  }

  const merchants = [...grouped.values()]
    .map((row) => ({ label: row.label, amount: finiteOrZero(row.amount), count: row.count }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'es'))

  if (merchants.length === 0) return null

  const top = merchants.slice(0, MAX_BREAKDOWN_ROWS)
  const rest = merchants.slice(MAX_BREAKDOWN_ROWS)
  const rows = top.map((row) => ({ ...row }))
  if (rest.length > 0) {
    rows.push({
      label: top.some((row) => row.label === 'Otros') ? 'Más comercios' : 'Otros',
      amount: safeSum(rest.map((row) => row.amount)),
      count: safeSum(rest.map((row) => row.count)),
    })
  }
  return {
    rows,
    total: safeSum(rows.map((row) => row.amount)),
    categoryCount: merchants.length,
  }
}

function previousBreakdownTotals(
  spec: QuerySpec,
  state: FinancialState,
  period: QueryPeriod,
  todayISO: string,
  projection: ProjectionResult,
  dataScope: 'paid' | 'registered',
  movementKind: MovementBucket,
  byMerchant: boolean,
): Map<string, number> | undefined {
  if (period.id === 'all_time') return undefined
  const prev = comparisonPeriodFor(period, todayISO, 'previous_period')
  if (!prev) return undefined
  const prevLedger = buildQueryLedger(
    state,
    prev.startISO,
    prev.endISO,
    dataScope,
    todayISO,
    projection,
  )
  const positive = rawPositiveTotals(prevLedger.entries, spec, movementKind, byMerchant)
  if (positive.size === 0) return undefined
  const totals = new Map<string, number>()
  for (const row of positive.values()) totals.set(row.label, row.amount)
  return totals
}

function breakdownRows(
  grouped: GroupedBreakdown,
  filterBase: AnswerFilter,
  byMerchant = false,
  previousTotals?: ReadonlyMap<string, number>,
): AnswerBreakdownRow[] {
  return grouped.rows.map((row, index) => {
    const share = grouped.total > 0 ? Math.min(1, Math.max(0, row.amount / grouped.total)) : 0
    const filter: AnswerFilter = { ...filterBase }
    if (index < MAX_BREAKDOWN_ROWS) {
      if (byMerchant) filter.search = row.label
      else filter.category = row.label
    }
    const result: AnswerBreakdownRow = { label: row.label, amount: row.amount, share, filter }
    if (row.count > 0) result.count = row.count
    if (row.count >= 2 && row.amount > 0) result.average = Math.round(row.amount / row.count)
    if (index < MAX_BREAKDOWN_ROWS && previousTotals) {
      const prev = previousTotals.get(row.label)
      if (prev !== undefined && prev > 0) {
        result.previousDeltaPercent = Math.round(((row.amount - prev) / prev) * 100)
      }
    }
    return result
  })
}

function breakdownCaption(
  grouped: GroupedBreakdown,
  period: QueryPeriod,
  byMerchant = false,
): string {
  const noun = byMerchant
    ? plural(grouped.categoryCount, 'comercio', 'comercios')
    : plural(grouped.categoryCount, 'categoría', 'categorías')
  return `${noun} · ${period.label}`
}

function buildBreakdownAlternate(
  spec: QuerySpec,
  period: QueryPeriod,
  primaryEntries: readonly QueryLedgerEntry[],
  registeredEntries: readonly QueryLedgerEntry[] | undefined,
  primaryScope: 'paid' | 'registered',
  movementKind: MovementBucket,
  altByMerchant: boolean,
  altPrevTotals: ReadonlyMap<string, number> | undefined,
): AnswerBreakdownAlternate | undefined {
  if (spec.category) return undefined
  const altGroup = altByMerchant ? groupLedgerByMerchant : groupLedgerByCategory
  const altPrimaryGrouped = altGroup(primaryEntries, spec, movementKind)
  const altSecondaryGrouped = registeredEntries
    ? altGroup(registeredEntries, spec, movementKind)
    : null
  if (!altPrimaryGrouped && !altSecondaryGrouped) return undefined
  const primarySafe = altPrimaryGrouped ?? { rows: [], total: 0, categoryCount: 0 }
  const alternate: AnswerBreakdownAlternate = {
    grouping: altByMerchant ? 'merchant' : 'category',
    rows: breakdownRows(
      primarySafe,
      baseFilter(spec, period, primaryScope, movementKind),
      altByMerchant,
      altPrevTotals,
    ),
    caption: breakdownCaption(primarySafe, period, altByMerchant),
  }
  if (altSecondaryGrouped) {
    alternate.secondary = {
      scope: 'registered',
      total: altSecondaryGrouped.total,
      rows: breakdownRows(
        altSecondaryGrouped,
        baseFilter(spec, period, 'registered', movementKind),
        altByMerchant,
      ),
      caption: breakdownCaption(altSecondaryGrouped, period, altByMerchant),
    }
  }
  return alternate
}

function buildBreakdown(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const period = resolvePeriod(spec, state, todayISO)
  const scope = spec.scope ?? 'paid'
  const movementKind: MovementBucket = spec.movementKind === 'income' ? 'income' : 'expense'
  const byMerchant = spec.grouping === 'merchant'
  const groupEntries = byMerchant ? groupLedgerByMerchant : groupLedgerByCategory
  const title = byMerchant
    ? spec.category
      ? `Por comercio · ${categoryLabel(spec.category, movementKind)}`
      : movementKind === 'income'
        ? 'Por concepto'
        : 'Por comercio'
    : movementKind === 'income'
      ? 'En qué ingresé'
      : 'En qué gasté'

  if (scope === 'all') {
    const paidLedger = buildQueryLedger(state, period.startISO, period.endISO, 'paid', todayISO)
    const registeredLedger = buildQueryLedger(
      state,
      period.startISO,
      period.endISO,
      'registered',
      todayISO,
      projection,
    )
    const paidGrouped = groupEntries(paidLedger.entries, spec, movementKind)
    const registeredGrouped = groupEntries(registeredLedger.entries, spec, movementKind)

    if (paidGrouped === null && registeredGrouped === null) {
      return breakdownClarify(scope, movementKind, period, todayISO)
    }

    const paidRowsGrouped = paidGrouped ?? { rows: [], total: 0, categoryCount: 0 }
    const registeredRowsGrouped = registeredGrouped ?? {
      rows: [],
      total: 0,
      categoryCount: 0,
    }
    const notes = ['Pagado y registrado se muestran por separado.']
    const omissionNote = omissionsFootnote(
      mergeOmissions(paidLedger.omissions, registeredLedger.omissions),
    )
    if (omissionNote) notes.push(omissionNote)

    const prevTotals = previousBreakdownTotals(
      spec,
      state,
      period,
      todayISO,
      projection,
      'paid',
      movementKind,
      byMerchant,
    )
    const altPrevTotals = !spec.category
      ? previousBreakdownTotals(
          spec,
          state,
          period,
          todayISO,
          projection,
          'paid',
          movementKind,
          !byMerchant,
        )
      : undefined
    const alternate = buildBreakdownAlternate(
      spec,
      period,
      paidLedger.entries,
      registeredLedger.entries,
      'paid',
      movementKind,
      !byMerchant,
      altPrevTotals,
    )

    const answer: Extract<ChatAnswer, { kind: 'breakdown' }> = {
      kind: 'breakdown',
      title,
      total: paidRowsGrouped.total,
      scope: 'all',
      grouping: byMerchant ? 'merchant' : 'category',
      rows: breakdownRows(
        paidRowsGrouped,
        baseFilter(spec, period, 'paid', movementKind),
        byMerchant,
        prevTotals,
      ),
      caption: breakdownCaption(paidRowsGrouped, period, byMerchant),
      secondary: {
        scope: 'registered',
        total: registeredRowsGrouped.total,
        rows: breakdownRows(
          registeredRowsGrouped,
          baseFilter(spec, period, 'registered', movementKind),
          byMerchant,
        ),
        caption: breakdownCaption(registeredRowsGrouped, period, byMerchant),
      },
      footnote: notes.join(' · '),
    }
    if (alternate) answer.alternate = alternate
    return answer
  }

  if (scope === 'paid') {
    const paidLedger = buildQueryLedger(state, period.startISO, period.endISO, 'paid', todayISO)
    const paidGrouped = groupEntries(paidLedger.entries, spec, movementKind)
    const closedScan =
      period.endISO < todayISO
        ? scanRegisteredInClosedPeriod(projection, period, spec, todayISO, movementKind)
        : undefined
    const registeredLedger =
      closedScan !== undefined && !closedScan.applicable
        ? undefined
        : buildQueryLedger(
            state,
            period.startISO,
            period.endISO,
            'registered',
            todayISO,
            projection,
          )
    const registeredGrouped =
      registeredLedger !== undefined
        ? groupEntries(registeredLedger.entries, spec, movementKind)
        : null

    if (paidGrouped === null && registeredGrouped === null) {
      return breakdownClarify(scope, movementKind, period, todayISO)
    }

    const paidSafe = paidGrouped ?? { rows: [], total: 0, categoryCount: 0 }
    const notes: string[] = []
    const omissionNote = omissionsFootnote(
      mergeOmissions(paidLedger.omissions, registeredLedger?.omissions ?? closedScan?.omissions),
    )
    if (omissionNote) notes.push(omissionNote)

    const prevTotals = previousBreakdownTotals(
      spec,
      state,
      period,
      todayISO,
      projection,
      'paid',
      movementKind,
      byMerchant,
    )
    const altPrevTotals = !spec.category
      ? previousBreakdownTotals(
          spec,
          state,
          period,
          todayISO,
          projection,
          'paid',
          movementKind,
          !byMerchant,
        )
      : undefined
    const alternate = buildBreakdownAlternate(
      spec,
      period,
      paidLedger.entries,
      registeredGrouped !== null ? registeredLedger?.entries : undefined,
      'paid',
      movementKind,
      !byMerchant,
      altPrevTotals,
    )

    const answer: Extract<ChatAnswer, { kind: 'breakdown' }> = {
      kind: 'breakdown',
      title,
      total: paidSafe.total,
      scope: 'paid',
      grouping: byMerchant ? 'merchant' : 'category',
      rows: breakdownRows(
        paidSafe,
        baseFilter(spec, period, 'paid', movementKind),
        byMerchant,
        prevTotals,
      ),
      caption: breakdownCaption(paidSafe, period, byMerchant),
    }
    if (registeredGrouped !== null) {
      answer.secondary = {
        scope: 'registered',
        total: registeredGrouped.total,
        rows: breakdownRows(
          registeredGrouped,
          baseFilter(spec, period, 'registered', movementKind),
          byMerchant,
        ),
        caption: breakdownCaption(registeredGrouped, period, byMerchant),
      }
      notes.push('Pagado y registrado se muestran por separado.')
    }
    if (alternate) answer.alternate = alternate
    if (notes.length > 0) answer.footnote = notes.join(' · ')
    return answer
  }

  const ledger = buildQueryLedger(
    state,
    period.startISO,
    period.endISO,
    scope,
    todayISO,
    projection,
  )
  const grouped = groupEntries(ledger.entries, spec, movementKind)
  if (grouped === null) {
    return breakdownClarify(scope, movementKind, period, todayISO)
  }

  const notes: string[] = []
  const omissionNote = omissionsFootnote(ledger.omissions)
  if (omissionNote) notes.push(omissionNote)

  const prevTotals = previousBreakdownTotals(
    spec,
    state,
    period,
    todayISO,
    projection,
    scope,
    movementKind,
    byMerchant,
  )
  const altPrevTotals = !spec.category
    ? previousBreakdownTotals(
        spec,
        state,
        period,
        todayISO,
        projection,
        scope,
        movementKind,
        !byMerchant,
      )
    : undefined
  const alternate = buildBreakdownAlternate(
    spec,
    period,
    ledger.entries,
    undefined,
    scope,
    movementKind,
    !byMerchant,
    altPrevTotals,
  )

  const answer: Extract<ChatAnswer, { kind: 'breakdown' }> = {
    kind: 'breakdown',
    title,
    total: grouped.total,
    scope,
    grouping: byMerchant ? 'merchant' : 'category',
    rows: breakdownRows(
      grouped,
      baseFilter(spec, period, scope, movementKind),
      byMerchant,
      prevTotals,
    ),
    caption: breakdownCaption(grouped, period, byMerchant),
  }
  if (alternate) answer.alternate = alternate
  if (notes.length > 0) answer.footnote = notes.join(' · ')
  return answer
}

function buildBalance(spec: QuerySpec, state: FinancialState): ChatAnswer {
  if (spec.pocketId !== undefined) {
    const pocket = state.pockets.find((item) => item.id === spec.pocketId)
    if (pocket === undefined) {
      return {
        kind: 'clarify',
        title: 'Saldo actual',
        body: 'No encontré ese bolsillo.',
        suggestions: [],
      }
    }
    const balance = finiteOrZero(pocket.balance)
    return {
      kind: 'metric',
      title: 'Saldo actual',
      overline: 'Hoy',
      amount: balance,
      detail: { kind: 'balance', rows: [{ label: pocket.name, amount: balance }] },
      caption: pocket.name + ' ' + formatCOP(balance),
      filter: { pocketId: spec.pocketId },
    }
  }
  const pockets = activePockets(state)
  const total = safeSum(pockets.map((pocket) => finiteOrZero(pocket.balance)))
  const caption =
    pockets.length === 0
      ? 'Sin bolsillos activos'
      : pockets
          .map((pocket) => `${pocket.name} ${formatCOP(finiteOrZero(pocket.balance))}`)
          .join(' · ')
  return {
    kind: 'metric',
    title: 'Saldo actual',
    overline: 'Hoy',
    amount: total,
    detail: {
      kind: 'balance',
      rows: pockets.map((pocket) => ({
        id: pocket.id,
        label: pocket.name,
        amount: finiteOrZero(pocket.balance),
      })),
    },
    caption,
    filter: {},
  }
}

/** Real safe-to-spend: balance minus goals, floor and commitments until payday. */
function buildSafeToSpend(
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  payCycleDays?: readonly number[],
  dailySpending?: boolean,
  pocketId?: string,
): ChatAnswer {
  const cycle = resolvePayCycle(state, payCycleDays, todayISO)
  const commitments = buildCommitments(projection.timelineEvents ?? [], todayISO)
  const safe = computeSafeToSpend({
    state,
    commitments,
    events: projection.timelineEvents ?? [],
    goals: state.goals ?? [],
    cycle,
    todayISO,
  })
  if (pocketId !== undefined) {
    const pocket = activePockets(state).find((p) => p.id === pocketId)
    const row = pocketAvailability(state, commitments, todayISO, cycle.nextPaydayISO).get(pocketId)
    if (!row || !pocket)
      return {
        kind: 'clarify',
        title: 'Disponible',
        body: 'No encontré ese bolsillo activo.',
        suggestions: [],
      }
    const available = Math.min(row.remaining, Math.max(0, safe.available))
    const daily = dailyAllowance(safe, available)
    const showDaily = dailySpending && daily !== undefined
    const rows = [
      { label: 'Saldo actual', amount: row.balance },
      { label: 'Pagos pendientes', amount: -row.committed },
      { label: 'Meta', amount: -row.goalReserved },
      { label: 'Reserva y faltantes de otras cuentas', amount: available - row.remaining },
    ].filter((r, i) => i === 0 || r.amount !== 0)
    return {
      kind: 'metric',
      title:
        available < 0 ? 'Faltante' : showDaily ? 'Puedes gastar al día' : 'Disponible para gastar',
      overline: pocket.name,
      amount: showDaily ? daily.amount : available,
      detail: { kind: 'available', rows },
      caption: `${pocket.name} · ${availabilityPeriod(safe)}`,
      filter: { pocketId },
    }
  }
  const deductions = [
    { label: 'Metas', amount: -finiteOrZero(safe.goalReserved) },
    { label: 'Reserva', amount: -finiteOrZero(safe.floor) },
    { label: 'Pagos pendientes', amount: -finiteOrZero(safe.committed) },
  ].filter((row) => row.amount !== 0)
  const daily = dailyAllowance(safe)
  const showDaily = dailySpending && daily !== undefined
  return {
    kind: 'metric',
    title:
      safe.available < 0
        ? 'Faltante'
        : showDaily
          ? safe.remainingToday < 0
            ? 'Te pasaste hoy'
            : safe.spentToday > 0
              ? 'Puedes gastar hoy'
              : 'Puedes gastar al día'
          : 'Disponible para gastar',
    overline: 'Hoy',
    amount: showDaily ? daily.amount : finiteOrZero(safe.available),
    detail: {
      kind: 'available',
      ...(safe.source === 'estimated' ? {} : { untilISO: safe.nextPaydayISO }),
      rows: deductions.length
        ? [{ label: 'Saldo actual', amount: finiteOrZero(safe.totalBalance) }, ...deductions]
        : [],
    },
    caption: showDaily ? daily.caption : availabilityPeriod(safe),
    secondary: showDaily
      ? {
          label: 'Disponible para gastar',
          amount: safe.available,
          caption: availabilityPeriod(safe),
        }
      : daily,
    filter: {},
  }
}
function findNextDebtPayment(
  projection: ProjectionResult,
  state: FinancialState,
  todayISO: string,
  allowedDebtIds?: ReadonlySet<string>,
): { debtId: string; dateISO: string; amount: number; debtName: string } | undefined {
  let candidate: ProjectionResult['timelineEvents'][number] | undefined
  for (const event of projection.timelineEvents ?? []) {
    if (event.source !== 'debt') continue
    if (allowedDebtIds !== undefined && (!event.debtId || !allowedDebtIds.has(event.debtId))) {
      continue
    }
    if (event.paid || event.skipped) continue
    if (event.dateISO < todayISO) continue
    if (!Number.isFinite(event.amount)) continue
    if (
      candidate === undefined ||
      event.dateISO < candidate.dateISO ||
      (event.dateISO === candidate.dateISO && event.key < candidate.key)
    ) {
      candidate = event
    }
  }
  if (!candidate) return undefined
  const debt = state.debts.find((item) => item.id === candidate?.debtId)
  const debtId = candidate.debtId ?? debt?.id
  if (!debtId) return undefined
  return {
    debtId,
    dateISO: candidate.dateISO,
    amount: Math.abs(finiteOrZero(candidate.amount)),
    debtName: debt?.name ?? candidate.title,
  }
}

function buildDebts(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const activeDebts = state.debts.filter((debt) => debt.active && finiteOrZero(debt.balance) > 0)
  if (activeDebts.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin deudas',
      body: 'No tienes deudas activas con saldo pendiente.',
      suggestions: [],
    }
  }

  const filterText = (spec.debtName ?? spec.search)?.trim()
  const exactDebts = filterText
    ? activeDebts.filter((debt) => matchesTextQueryExact(debt.name, filterText))
    : activeDebts
  const debts =
    filterText && exactDebts.length === 0
      ? activeDebts.filter((debt) => matchesTextQuery(debt.name, filterText))
      : exactDebts
  if (debts.length === 0 && filterText) {
    return {
      kind: 'clarify',
      title: withSearchSuffix('Sin deudas', filterText),
      body: `No encontré una deuda activa que coincida con "${filterText}".`,
      suggestions: [
        { label: 'Ver todas las deudas', patch: { debtName: undefined, search: undefined } },
      ],
    }
  }

  const rows = debts.map((debt) => {
    const nextRow = generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, 1)
      .rows[0]
    return {
      debtId: debt.id,
      name: debt.name,
      balance: finiteOrZero(debt.balance),
      monthlyPayment: nextRow?.payment ?? finiteOrZero(debt.monthlyPayment),
    }
  })
  const total = safeSum(rows.map((row) => row.balance))
  let caption = plural(rows.length, 'deuda activa', 'deudas activas')
  if (rows.length === 1 && filterText) {
    const singleDebt = debts[0]!
    const parts = [`Cuota ${formatCOP(Math.round(rows[0]!.monthlyPayment))}`]
    if (finiteOrZero(singleDebt.annualRateEA) > 0) {
      parts.push(`${Math.round(singleDebt.annualRateEA * 100)}% EA`)
    }
    if (singleDebt.paymentDay > 0) parts.push(`Día ${singleDebt.paymentDay}`)
    caption = parts.join(' · ')
  }
  const answer: ChatAnswer = {
    kind: 'debts',
    title: rows.length === 1 && filterText ? rows[0]!.name : withSearchSuffix('Deudas', filterText),
    total,
    rows,
    caption,
  }
  const allowedDebtIds = filterText ? new Set(debts.map((debt) => debt.id)) : undefined
  const nextPayment = findNextDebtPayment(projection, state, todayISO, allowedDebtIds)
  if (nextPayment) answer.nextPayment = nextPayment
  return answer
}

function buildReceivables(spec: QuerySpec, state: FinancialState): ChatAnswer {
  const activeReceivables = state.receivables
    .filter((receivable) => !receivable.collected && receivableRemainingAmount(receivable) > 0)
    .slice()
    .sort(
      (a, b) =>
        a.expectedDateISO.localeCompare(b.expectedDateISO) ||
        a.debtor.localeCompare(b.debtor, 'es'),
    )

  if (activeReceivables.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin cobros pendientes',
      body: 'No tienes cuentas por cobrar pendientes.',
      suggestions: [],
    }
  }

  const filterText = spec.search?.trim()
  const exactReceivables = filterText
    ? activeReceivables.filter((receivable) =>
        matchesTextQueryExact(`${receivable.debtor} ${receivable.title}`, filterText),
      )
    : activeReceivables
  const receivables =
    filterText && exactReceivables.length === 0
      ? activeReceivables.filter((receivable) =>
          matchesTextQuery(`${receivable.debtor} ${receivable.title}`, filterText),
        )
      : exactReceivables

  if (receivables.length === 0 && filterText) {
    return {
      kind: 'clarify',
      title: withSearchSuffix('Sin cobros pendientes', filterText),
      body: `No hay cobros pendientes que coincidan con "${filterText}".`,
      suggestions: [{ label: 'Ver todos los cobros', patch: { search: undefined } }],
    }
  }

  const rows = receivables.map((receivable) => ({
    receivableId: receivable.id,
    debtor: receivable.debtor,
    title: receivable.title,
    amount: receivableRemainingAmount(receivable),
    expectedDateISO: receivable.expectedDateISO,
  }))
  const firstDebtorKey = rows[0] ? normalizeText(rows[0].debtor).text.trim() : ''
  const singleDebtor =
    Boolean(filterText) &&
    rows.length > 0 &&
    rows.every((row) => normalizeText(row.debtor).text.trim() === firstDebtorKey)
  const baseCaption = plural(rows.length, 'cobro pendiente', 'cobros pendientes')
  const caption = singleDebtor
    ? `${baseCaption} · Próximo ${formatSpanishDate(rows[0]!.expectedDateISO, 'short')}`
    : baseCaption
  return {
    kind: 'receivables',
    title: singleDebtor
      ? `Por cobrar · ${rows[0]!.debtor}`
      : withSearchSuffix('Por cobrar', filterText),
    total: safeSum(rows.map((row) => row.amount)),
    rows,
    caption,
  }
}

/**
 * Remunerated-pocket yield is not ordinary income: it never enters the
 * movement ledger, so it gets its own card. Only paid accruals count; there is
 * no yield reversal kind to net against.
 */
function buildYields(spec: QuerySpec, state: FinancialState, todayISO: string): ChatAnswer {
  const period = resolvePeriod(spec, state, todayISO)
  const entries = (state.ledger ?? []).filter(
    (entry) =>
      entry.kind === 'yield_accrual' &&
      entry.effectiveDateISO >= period.startISO &&
      entry.effectiveDateISO <= period.endISO,
  )

  if (entries.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin rendimientos',
      body: `No hay rendimientos abonados en ${period.label}.`,
      suggestions: [],
    }
  }

  return {
    kind: 'metric',
    title: 'Rendimientos',
    overline: `${period.label} · Remunerada`,
    amount: safeSum(entries.map((entry) => Math.abs(finiteOrZero(entry.amount)))),
    caption: plural(entries.length, 'rendimiento', 'rendimientos'),
    footnote: 'No es ingreso ordinario; se abona a la remunerada.',
    filter: {
      period: { startISO: period.startISO, endISO: period.endISO },
      source: 'yield',
    },
  }
}

function buildUpcoming(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const horizon = finiteHorizon(spec.horizonDays)
  const startISO = spec.period?.startISO ?? todayISO
  const endISO = spec.period?.endISO ?? addDaysISO(todayISO, horizon - 1)
  const movementKind: MovementBucket = spec.movementKind === 'income' ? 'income' : 'expense'

  // A period that starts in the past still has to show occurrences before
  // today, which the caller's from-today projection leaves out.
  const sourceProjection =
    startISO < todayISO
      ? projectCashFlow(state, {
          startDateISO: startISO,
          horizonDays: daysBetweenISO(startISO, endISO) + 1,
        })
      : projection

  const baseEvents = timelineEventsInRange(sourceProjection, startISO, endISO)
    .filter((event) => event.source === 'rule' || event.source === 'debt')
    .filter((event) => !event.paid && !event.skipped)
    .filter((event) => event.scheduledDateISO >= startISO && event.scheduledDateISO <= endISO)
    .filter((event) => event.kind === movementKind)
    .filter((event) => categoryMatches(event.category, movementKind, spec.category))
    .filter((event) => !spec.pocketId || event.pocketId === spec.pocketId)
  const exactEvents = baseEvents.filter((event) => matchesTextQueryExact(event.title, spec.search))
  const events = (
    spec.search?.trim() && exactEvents.length === 0
      ? baseEvents.filter((event) => matchesTextQuery(event.title, spec.search))
      : exactEvents
  ).sort(
    (a, b) => a.scheduledDateISO.localeCompare(b.scheduledDateISO) || a.key.localeCompare(b.key),
  )

  if (events.length === 0) {
    const noun = movementKind === 'income' ? 'ingresos' : 'pagos'
    const baseTitle = movementKind === 'income' ? 'Sin ingresos próximos' : 'Sin pagos próximos'
    return {
      kind: 'clarify',
      title: withSearchSuffix(baseTitle, spec.search),
      body: `No hay ${noun} programados en los próximos ${horizon} días.`,
      suggestions: [
        ...(spec.search?.trim() || spec.pocketId
          ? [{ label: 'Ver todos los próximos', patch: { search: undefined, pocketId: undefined } }]
          : []),
        { label: 'Próximos 7 días', patch: { horizonDays: 7 } },
        { label: 'Próximos 30 días', patch: { horizonDays: 30 } },
      ],
    }
  }

  const total = safeSum(
    events
      .filter((event) => !event.historicalAmountUnknown)
      .map((event) => Math.abs(finiteOrZero(event.amount))),
  )
  const visibleEvents: AnswerEvent[] = events.slice(0, MAX_UPCOMING_EVENTS).map((event) => ({
    key: event.key,
    dateISO: event.scheduledDateISO,
    title: event.title,
    category: categoryLabel(event.category, movementKind),
    amount: Math.abs(finiteOrZero(event.amount)),
    kind: event.kind === 'income' ? 'income' : 'expense',
    source: event.source === 'debt' ? 'debt' : 'rule',
    recordStatus: 'pending',
    pocketId: event.pocketId,
    unknownAmount: event.historicalAmountUnknown === true,
    ...(event.scheduledDateISO < todayISO ? { overdue: true } : {}),
  }))

  const search = spec.search?.trim()
  return {
    kind: 'events',
    title: withSearchSuffix(
      movementKind === 'income' ? 'Próximos ingresos' : 'Próximos pagos',
      search,
    ),
    events: visibleEvents,
    total,
    hasMore: events.length > MAX_UPCOMING_EVENTS,
    filter: {
      period: { startISO, endISO },
      scope: 'registered',
      kind: movementKind,
      ...(spec.category ? { category: categoryLabel(spec.category, movementKind) } : {}),
      ...(search ? { search } : {}),
      ...(spec.pocketId ? { pocketId: spec.pocketId } : {}),
    },
    scope: 'registered',
  }
}

function samplePoints<T>(points: readonly T[], max: number): T[] {
  if (points.length <= max) return [...points]
  const sampled: T[] = []
  const lastIndex = points.length - 1
  for (let index = 0; index < max; index += 1) {
    sampled.push(points[Math.round((index * lastIndex) / (max - 1))]!)
  }
  return sampled
}

function projectionEndISO(period: QueryPeriod, todayISO: string): string {
  if (period.id === 'this_month') return endOfMonth(todayISO)
  if (period.id === 'this_year') return `${todayISO.slice(0, 4)}-12-31`
  return period.endISO
}

function buildProjection(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  let endISO: string
  if (spec.period) {
    endISO = projectionEndISO(spec.period, todayISO)
  } else if (spec.horizonDays !== undefined) {
    endISO = addDaysISO(todayISO, finiteHorizon(spec.horizonDays) - 1)
  } else {
    endISO = endOfMonth(todayISO)
  }

  const forecast = endISO > todayISO ? spendingForecast(state, projection, todayISO) : undefined
  const points = (forecast?.points ?? projection.points ?? []).filter(
    (point) => point.dateISO >= todayISO && point.dateISO <= endISO && Number.isFinite(point.total),
  )

  if (points.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin proyección',
      body: projection.error
        ? projection.error
        : `No hay puntos de proyección hasta el ${formatSpanishDate(endISO, 'short')}.`,
      suggestions: [{ label: 'Fin de mes', patch: { period: currentMonthPeriod(todayISO) } }],
    }
  }

  const last = points[points.length - 1]!
  const lowest = points.reduce((best, point) => (point.total < best.total ? point : best))
  const estimated =
    forecast &&
    last.total !== projection.points.find((point) => point.dateISO === last.dateISO)?.total
  const breaches = forecast
    ? points.filter((point) => point.belowFloor).length
    : (projection.floorBreaches ?? []).filter(
        (breach) => breach.dateISO >= todayISO && breach.dateISO <= endISO,
      ).length

  const floor =
    Number.isFinite(state.liquidityFloor) && state.liquidityFloor >= 0 ? state.liquidityFloor : 0

  return {
    kind: 'projection',
    title: estimated ? 'Con gastos habituales' : 'Cómo voy',
    endBalance: finiteOrZero(last.total),
    endDateISO: last.dateISO,
    lowest: { dateISO: lowest.dateISO, total: finiteOrZero(lowest.total) },
    points: samplePoints(points, MAX_PROJECTION_POINTS).map((point) => ({
      dateISO: point.dateISO,
      total: finiteOrZero(point.total),
    })),
    breaches,
    floor,
    caption: `Proyección hasta el ${formatSpanishDate(last.dateISO, 'short')}${estimated ? ' con gastos habituales' : ''}`,
  }
}

function trendClarify(): ChatAnswer {
  return {
    kind: 'clarify',
    title: 'Sin tendencia',
    body: 'No hay un rango válido para calcular la tendencia.',
    suggestions: [],
  }
}

function buildTrend(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const period =
    spec.period !== undefined ? resolvePeriod(spec, state, todayISO) : trendDefaultPeriod(todayISO)
  if (period.startISO > period.endISO) return trendClarify()
  const monthSlots = trendMonthList(period)
  if (monthSlots === null) return trendClarify()

  // 'all' means "both sources" for other cards; a trend is a single series.
  // Keep paid as the displayed series and say registered is left out.
  const dataScope: 'paid' | 'registered' = spec.scope === 'registered' ? 'registered' : 'paid'
  const ledger = buildQueryLedger(
    state,
    period.startISO,
    period.endISO,
    dataScope,
    todayISO,
    projection,
  )

  const buckets = new Map<string, { income: number; expense: number }>()
  for (const slot of monthSlots) {
    buckets.set(slot.monthISO, { income: 0, expense: 0 })
  }
  for (const entry of ledger.entries) {
    if (!matchesLedgerFilters(entry, spec)) continue
    const bucket = buckets.get(entry.dateISO.slice(0, 7))
    if (bucket === undefined) continue
    const bucketKind = bucketOf(entry)
    const magnitude = entryMagnitude(entry)
    bucket[bucketKind] += entry.isReversal ? -magnitude : magnitude
  }

  const months = monthSlots.map((slot) => {
    const bucket = buckets.get(slot.monthISO)
    return {
      monthISO: slot.monthISO,
      label: slot.label,
      income: finiteOrZero(bucket?.income),
      expense: finiteOrZero(bucket?.expense),
    }
  })

  const notes: string[] = []
  if (spec.scope === 'all') notes.push('Solo pagado; el registrado no está incluido.')
  const omissionNote = omissionsFootnote(ledger.omissions)
  if (omissionNote) notes.push(omissionNote)

  const scopeLabel = dataScope === 'registered' ? 'Registrado' : 'Pagado'
  const answer: ChatAnswer = {
    kind: 'trend',
    title: contextualTitle('Tendencia', spec, state, spec.movementKind),
    scope: dataScope,
    months,
    caption: `${period.label} · ${scopeLabel}`,
    filter: baseFilter(spec, period, dataScope, spec.movementKind),
  }
  if (notes.length > 0) answer.footnote = notes.join(' · ')
  return answer
}

const COMPARABLE_KINDS: ReadonlySet<QuerySpec['kind']> = new Set([
  'movements',
  'breakdown',
  'events',
  'trend',
])

/** Kinds whose answers describe money moving during a period. */
const MOVEMENT_STYLE_KINDS: ReadonlySet<QuerySpec['kind']> = new Set([
  ...COMPARABLE_KINDS,
  'upcoming',
])

/** Base answers must never see 'compare' and try to resolve a comparison again. */
function withoutCompare(spec: QuerySpec): QuerySpec {
  if (spec.compare === undefined && spec.comparePeriod === undefined) return spec
  const { compare: _compare, comparePeriod: _comparePeriod, ...rest } = spec
  return rest
}

function comparisonCurrentPeriod(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
): QueryPeriod {
  // A trend without an explicit period uses its own six-month window; every
  // other kind uses the normal default period.
  if (spec.kind === 'trend' && spec.period === undefined) return trendDefaultPeriod(todayISO)
  return resolvePeriod(spec, state, todayISO)
}

interface ComparisonValue {
  amount: number
  caption: string
}

function comparisonValue(answer: ChatAnswer, spec: QuerySpec): ComparisonValue {
  switch (answer.kind) {
    case 'metric':
      return { amount: finiteOrZero(answer.amount), caption: answer.caption }
    case 'breakdown':
      return { amount: finiteOrZero(answer.total), caption: answer.caption }
    case 'events': {
      const amount = answer.total ?? safeSum(answer.events.map((event) => event.amount))
      const scope = answer.scope === 'registered' ? 'registered' : 'paid'
      return {
        amount: finiteOrZero(amount),
        caption: movementCaption(answer.events.length, scope),
      }
    }
    case 'trend': {
      const bucket = spec.movementKind === 'income' ? 'income' : 'expense'
      return {
        amount: safeSum(answer.months.map((month) => month[bucket])),
        caption: answer.caption,
      }
    }
    case 'clarify':
      return { amount: 0, caption: 'Sin movimientos' }
    default:
      return { amount: 0, caption: '' }
  }
}

function comparisonFilter(answer: ChatAnswer): AnswerFilter | null {
  switch (answer.kind) {
    case 'metric':
    case 'trend':
    case 'events':
      return answer.filter
    default:
      return null
  }
}

function comparisonFootnote(answer: ChatAnswer): string | undefined {
  switch (answer.kind) {
    case 'metric':
    case 'breakdown':
    case 'trend':
      return answer.footnote
    case 'events':
      return answer.footnote
    default:
      return undefined
  }
}

function comparisonTitle(answer: ChatAnswer, spec: QuerySpec): string {
  if (answer.kind !== 'clarify') return answer.title
  const noun = movementNoun(spec.movementKind)
  return noun.charAt(0).toUpperCase() + noun.slice(1)
}

/** The comparison uses the primary series of the base answer, so its badge must match. */
function comparisonScope(answer: ChatAnswer, spec: QuerySpec): QueryScope {
  switch (answer.kind) {
    case 'metric':
    case 'breakdown':
      // Scope 'all' still shows paid as the primary figure in these cards.
      return answer.scope === 'registered' ? 'registered' : 'paid'
    case 'trend':
    case 'events':
      return answer.scope ?? spec.scope ?? 'paid'
    default:
      return spec.scope ?? 'paid'
  }
}

function normalizeCategoryKey(value: string): string {
  return [...value.normalize('NFD')]
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0
      return code < 0x300 || code > 0x36f
    })
    .join('')
    .toLowerCase()
    .trim()
}

/** «Cuando me llega la prima»: next prima (June/December) via the payroll module. */
function buildPayroll(state: FinancialState, todayISO: string): ChatAnswer {
  let monthlySalary = 0
  let calculation: ReturnType<typeof calculatePayroll> | undefined

  if (state.payroll) {
    const { inputs, resolution } = buildPayrollInputs({
      profile: state.payroll,
      rules: state.rules,
      todayISO,
    })
    monthlySalary = resolution.monthlySalary
    if (monthlySalary > 0) calculation = calculatePayroll(inputs)
  } else {
    const sources = detectSalarySources(state.rules)
    const selected = selectDetectedSalary(sources)
    const chosen = selected.length > 0 ? selected : sources
    monthlySalary = sumSalarySources(chosen)
    if (monthlySalary > 0) {
      const selectedIds = chosen.map((source) => source.ruleId)
      const startISO = salaryStartDate(state.rules, selectedIds) ?? `${todayISO.slice(0, 4)}-01-01`
      calculation = calculatePayroll({
        monthlySalary,
        variableMonthlyPay: 0,
        employmentStartISO: startISO,
        asOfISO: todayISO,
        transportAllowanceMode: 'auto',
        vacationTakenDays: 0,
        vacationCarryoverDays: 0,
      })
    }
  }

  if (calculation === undefined || monthlySalary <= 0) {
    return {
      kind: 'clarify',
      title: 'Prima sin salario registrado',
      body: 'Para estimar tu prima, registra tu salario en Plata → Ingresos y gastos o en Prestaciones.',
      suggestions: [],
    }
  }

  const year = todayISO.slice(0, 4)
  const nextPrima =
    calculation.upcoming.find(
      (payout) => payout.concept.startsWith('prima') && payout.payDateISO >= todayISO,
    ) ??
    (todayISO <= `${year}-06-30`
      ? calculation.current.primaJunio
      : calculation.current.primaDiciembre)
  const cesantias =
    calculation.upcoming.find((payout) => payout.concept === 'cesantias') ??
    calculation.current.cesantias

  return {
    kind: 'metric',
    title: 'Prima estimada',
    overline: 'Prestaciones',
    amount: Math.round(finiteOrZero(nextPrima.amount)),
    caption:
      `${nextPrima.periodLabel}: te llega el ${formatSpanishDate(nextPrima.payDateISO, 'short')}. ` +
      `Salario mensual ${formatCOP(Math.round(monthlySalary))}.`,
    secondary: {
      label: 'Cesantías',
      amount: Math.round(finiteOrZero(cesantias.amount)),
      caption: formatSpanishDate(cesantias.payDateISO, 'short'),
    },
    filter: {},
  }
}

function findBudgetItem(
  items: ReturnType<typeof buildBudgetOverview>['items'],
  category: string | undefined,
) {
  if (category === undefined || category.trim() === '') return undefined
  const wanted = normalizeCategoryKey(expenseCategory(category))
  return items.find((item) => normalizeCategoryKey(expenseCategory(item.category)) === wanted)
}

/** «Como va mi presupuesto de comida»: month-to-date spend vs the envelope limit. */
function buildBudgets(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  budgets: readonly Budget[] | undefined,
): ChatAnswer {
  const list = budgets ?? []
  if (list.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin presupuestos',
      body: 'Puedes definir límites de gasto en Plata para ver cuánto llevas por categoría.',
      suggestions: [],
    }
  }
  const overview = buildBudgetOverview(state, list, todayISO)
  const item = findBudgetItem(overview.items, spec.category)

  if (spec.category && item === undefined) {
    return {
      kind: 'clarify',
      title: 'Presupuesto no encontrado',
      body:
        `No tienes un presupuesto para ${spec.category}. ` +
        `Tus presupuestos: ${overview.items.map((entry) => entry.category).join(', ')}.`,
      suggestions: [],
    }
  }

  if (item === undefined) {
    return {
      kind: 'metric',
      title: 'Presupuestos',
      overline: 'Este mes',
      amount: Math.round(finiteOrZero(overview.totalRemaining)),
      caption:
        `Gastaste ${formatCOP(Math.round(finiteOrZero(overview.totalSpent)))} de ` +
        `${formatCOP(Math.round(finiteOrZero(overview.totalLimit)))} este mes.`,
      secondary: {
        label: 'Gastado',
        amount: Math.round(finiteOrZero(overview.totalSpent)),
        caption: `Límite total ${formatCOP(Math.round(finiteOrZero(overview.totalLimit)))}`,
      },
      filter: {},
    }
  }

  const pct = item.limit > 0 ? Math.round((finiteOrZero(item.spent) / item.limit) * 100) : 0
  return {
    kind: 'metric',
    title: `Presupuesto de ${item.category}`,
    overline: 'Este mes',
    amount: Math.round(finiteOrZero(item.remaining)),
    caption: item.over
      ? `Te pasaste por ${formatCOP(Math.round(-finiteOrZero(item.remaining)))}: ` +
        `gastaste ${formatCOP(Math.round(finiteOrZero(item.spent)))} de ${formatCOP(Math.round(finiteOrZero(item.limit)))}.`
      : `Gastaste ${formatCOP(Math.round(finiteOrZero(item.spent)))} de ` +
        `${formatCOP(Math.round(finiteOrZero(item.limit)))} este mes. ` +
        `Te quedan ${formatCOP(Math.round(finiteOrZero(item.remaining)))}.`,
    secondary: {
      label: 'Gastado',
      amount: Math.round(finiteOrZero(item.spent)),
      caption: `${pct}% del límite`,
    },
    filter: { category: item.category },
  }
}
function buildBaseAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  budgets?: readonly Budget[],
  triage?: TriageSnapshot,
  payCycleDays?: readonly number[],
  includeContext = true,
): ChatAnswer {
  if (spec.kind === 'inbox') return buildInboxAnswer(triage)
  if (spec.kind === 'receipts') return buildReceiptsAnswer(triage)
  if (spec.kind === 'movements')
    return buildMovements(spec, state, todayISO, projection, budgets, includeContext)
  if (spec.kind === 'trend') return buildTrend(spec, state, todayISO, projection)
  if (spec.kind === 'breakdown') return buildBreakdown(spec, state, todayISO, projection)
  if (spec.kind === 'events') return buildMovementEvents(spec, state, todayISO, projection)
  if (spec.kind === 'balance') return buildBalance(spec, state)
  if (spec.kind === 'safe_to_spend')
    return buildSafeToSpend(
      state,
      todayISO,
      projection,
      payCycleDays,
      spec.dailySpending,
      spec.pocketId,
    )
  if (spec.kind === 'debts') return buildDebts(spec, state, todayISO, projection)
  if (spec.kind === 'receivables') return buildReceivables(spec, state)
  if (spec.kind === 'yields') return buildYields(spec, state, todayISO)
  if (spec.kind === 'upcoming') return buildUpcoming(spec, state, todayISO, projection)
  if (spec.kind === 'briefing')
    return buildBriefingAnswer(
      state,
      todayISO,
      projection,
      payCycleDays,
      spec.period?.id === 'this_month',
    )
  if (spec.kind === 'what_if')
    return buildWhatIfAnswer(spec, state, todayISO, projection, payCycleDays)
  if (spec.kind === 'affordability')
    return buildAffordabilityAnswer(spec.whatIfAmount, state, todayISO, projection)
  if (spec.kind === 'net_worth') return buildNetWorthAnswer(state)
  if (spec.kind === 'rate_comparison') return buildRateComparisonAnswer(state)
  if (spec.kind === 'income_split') return buildIncomeSplitAnswer(state)
  if (spec.kind === 'tool')
    return buildToolAnswer(
      spec,
      state,
      todayISO,
      projection,
      resolvePayCycle(state, payCycleDays, todayISO),
    )
  if (spec.kind === 'goals' || spec.kind === 'vehicle') {
    const cycle = resolvePayCycle(state, payCycleDays, todayISO)
    return spec.kind === 'goals'
      ? buildGoalAnswer(spec, state, todayISO, cycle)
      : buildVehicleAnswer(spec, state, todayISO, cycle)
  }
  if (spec.kind === 'payroll') return buildPayroll(state, todayISO)
  if (spec.kind === 'budgets') return buildBudgets(spec, state, todayISO, budgets)
  return buildProjection(spec, state, todayISO, projection)
}

interface ComparisonSpecs {
  /** Both specs are already stripped of 'compare'. */
  current: QuerySpec
  previous: QuerySpec
  currentPeriod: QueryPeriod
  previousPeriod: QueryPeriod
  /** Extra notes the caller wants prepended, e.g. the scope-all warning. */
  notes?: readonly string[]
}

function buildComparisonDrivers(
  current: QuerySpec,
  currentPeriod: QueryPeriod,
  previousPeriod: QueryPeriod,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  scope: QueryScope,
  filterBase: AnswerFilter,
): AnswerComparisonDriver[] {
  if (
    (current.kind !== 'movements' && current.kind !== 'breakdown' && current.kind !== 'events') ||
    current.movementKind === undefined
  ) {
    return []
  }
  const dataScope: 'paid' | 'registered' = scope === 'registered' ? 'registered' : 'paid'
  const byMerchant = Boolean(current.category)
  const currLedger = buildQueryLedger(
    state,
    currentPeriod.startISO,
    currentPeriod.endISO,
    dataScope,
    todayISO,
    projection,
  )
  const prevLedger = buildQueryLedger(
    state,
    previousPeriod.startISO,
    previousPeriod.endISO,
    dataScope,
    todayISO,
    projection,
  )
  const currMap = rawPositiveTotals(currLedger.entries, current, current.movementKind, byMerchant)
  const prevMap = rawPositiveTotals(prevLedger.entries, current, current.movementKind, byMerchant)
  const keys = new Set<string>([...currMap.keys(), ...prevMap.keys()])
  const drivers: AnswerComparisonDriver[] = []
  for (const key of keys) {
    const currEntry = currMap.get(key)
    const prevEntry = prevMap.get(key)
    const label = currEntry?.label ?? prevEntry?.label ?? key
    const currentAmount = currEntry?.amount ?? 0
    const previousAmount = prevEntry?.amount ?? 0
    const delta = currentAmount - previousAmount
    if (delta === 0) continue
    const filter: AnswerFilter = {
      ...filterBase,
      ...(byMerchant ? { search: label } : { category: label }),
    }
    drivers.push({ label, currentAmount, previousAmount, delta, filter })
  }
  drivers.sort(
    (a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.label.localeCompare(b.label, 'es'),
  )
  return drivers.slice(0, 3)
}

function buildComparisonAnswer(
  specs: ComparisonSpecs,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  budgets?: readonly Budget[],
): ChatAnswer {
  const { current, previous, currentPeriod, previousPeriod } = specs
  const currentAnswer = buildBaseAnswer(
    current,
    state,
    todayISO,
    projection,
    budgets,
    undefined,
    undefined,
    false,
  )
  const previousAnswer = buildBaseAnswer(
    previous,
    state,
    todayISO,
    projection,
    budgets,
    undefined,
    undefined,
    false,
  )

  // An ambiguity clarify ("¿Gastos o ingresos?" from a bare "movimientos"
  // with no direction on either side) must win over a fabricated "0 vs 0"
  // ("cuanto fue en movimientos este mes vs el mes pasado"). The same goes
  // when both sides only clarify. A one-sided empty-period clarify still
  // compares as a real zero against the side that has data.
  const isAmbiguityClarify = (answer: ChatAnswer): boolean =>
    answer.kind === 'clarify' && answer.title === '¿Gastos o ingresos?'
  if (isAmbiguityClarify(currentAnswer)) return currentAnswer
  if (isAmbiguityClarify(previousAnswer)) return previousAnswer
  if (currentAnswer.kind === 'clarify' && previousAnswer.kind === 'clarify') {
    return currentAnswer
  }

  const currentValue = comparisonValue(currentAnswer, current)
  const previousValue = comparisonValue(previousAnswer, previous)
  const delta = currentValue.amount - previousValue.amount
  const deltaPercent = previousValue.amount === 0 ? null : (delta / previousValue.amount) * 100
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'equal'

  const currentLabel =
    rangeLabel(currentPeriod.startISO, currentPeriod.endISO, todayISO) || currentPeriod.label
  const previousLabel =
    rangeLabel(previousPeriod.startISO, previousPeriod.endISO, todayISO) || previousPeriod.label
  const scope = comparisonScope(currentAnswer, current)
  const filter =
    comparisonFilter(currentAnswer) ??
    baseFilter(current, currentPeriod, scope, current.movementKind)
  const notes: string[] = [...(specs.notes ?? [])]
  const baseFootnote = comparisonFootnote(currentAnswer)
  if (baseFootnote) notes.push(baseFootnote)

  const answer: Extract<ChatAnswer, { kind: 'comparison' }> = {
    kind: 'comparison',
    title: comparisonTitle(currentAnswer, current),
    overline: `${currentLabel} vs ${previousLabel}`,
    current: {
      period: { startISO: currentPeriod.startISO, endISO: currentPeriod.endISO },
      label: currentLabel,
      amount: currentValue.amount,
      caption: currentValue.caption,
    },
    previous: {
      period: { startISO: previousPeriod.startISO, endISO: previousPeriod.endISO },
      label: previousLabel,
      amount: previousValue.amount,
      caption: previousValue.caption,
    },
    delta,
    deltaPercent,
    direction,
    scope,
    caption: `Comparado con ${previousLabel}`,
    filter,
  }
  const drivers = buildComparisonDrivers(
    current,
    currentPeriod,
    previousPeriod,
    state,
    todayISO,
    projection,
    scope,
    filter,
  )
  if (drivers.length > 0) answer.drivers = drivers
  if (notes.length > 0) answer.footnote = notes.join(' · ')
  return answer
}

/** Optional extras for buildAnswer; budgets live in app preferences, not in state. */
export interface BuildAnswerOptions {
  payCycleDays?: readonly number[]
  budgets?: readonly Budget[]
  /** Pending inbox/receipt items for triage queries; absent in pure money tests. */
  triage?: TriageSnapshot
}

function resolveAnswerOptions(
  arg: readonly Budget[] | BuildAnswerOptions | undefined,
): BuildAnswerOptions {
  if (!arg) return {}
  return Array.isArray(arg) ? { budgets: arg } : (arg as BuildAnswerOptions)
}

/** Live queries and patches may still contain calendar fallback dates. */
export function buildAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  budgetsOrOptions?: readonly Budget[] | BuildAnswerOptions,
): ChatAnswer {
  const options = resolveAnswerOptions(budgetsOrOptions)
  return buildBoundAnswer(
    withPayPeriods(spec, state, todayISO, options.payCycleDays),
    state,
    todayISO,
    projection,
    options,
  )
}

function compoundClarification(): ChatAnswer {
  return {
    kind: 'clarify',
    title: 'Divide la pregunta',
    body: `Puedo responder hasta ${MAX_COMPOUND_QUERIES} consultas independientes por mensaje. Envía las demás por separado.`,
    suggestions: [],
  }
}

// The question above the card is shared. Name the filter on each section,
// including when two categories or two periods have no matching entries.
function sectionAnswer(query: QuerySpec, answer: ChatAnswer): ChatAnswer {
  if (query.kind !== 'movements') return answer
  if (answer.kind === 'clarify' && query.movementKind) {
    const subject = query.movementKind === 'income' ? 'Ingresos' : 'Gastos'
    return {
      ...answer,
      title: [subject, query.category, query.period?.label].filter(Boolean).join(' · '),
    }
  }
  if (answer.kind === 'metric' && query.category) {
    return { ...answer, title: [answer.title, query.category].join(' · ') }
  }
  return answer
}

/** Rebuilding stored turns must preserve the range selected at the time. */
export function buildBoundAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  budgetsOrOptions?: readonly Budget[] | BuildAnswerOptions,
): ChatAnswer {
  if (spec.kind === 'compound') {
    const { queries } = spec
    if (
      spec.overflow ||
      !queries ||
      !isCompoundSize(queries.length) ||
      queries.some((query) => query.kind === 'compound')
    )
      return compoundClarification()
    const answers = queries.map((query) =>
      sectionAnswer(query, buildBoundAnswer(query, state, todayISO, projection, budgetsOrOptions)),
    )
    if (!answers.every((answer) => answer.kind !== 'compound')) return compoundClarification()
    return { kind: 'compound', title: 'Resumen de tus consultas', answers, queries }
  }
  const { budgets, triage, payCycleDays } = resolveAnswerOptions(budgetsOrOptions)
  const baseSpec = withoutCompare(spec)
  // Explicit target period ("X vs Y", named-month follow-up) wins over the
  // derived previous-period comparison.
  if (spec.comparePeriod !== undefined && COMPARABLE_KINDS.has(spec.kind)) {
    const currentPeriod = baseSpec.period ?? comparisonCurrentPeriod(baseSpec, state, todayISO)
    const notes: string[] = []
    if (spec.scope === 'all') notes.push('Solo pagado; el registrado no está incluido.')
    return buildComparisonAnswer(
      {
        current: baseSpec,
        previous: { ...baseSpec, period: spec.comparePeriod },
        currentPeriod,
        previousPeriod: spec.comparePeriod,
        notes,
      },
      state,
      todayISO,
      projection,
      budgets,
    )
  }
  if (!spec.compare || !COMPARABLE_KINDS.has(spec.kind)) {
    return buildBaseAnswer(baseSpec, state, todayISO, projection, budgets, triage, payCycleDays)
  }

  const currentPeriod = comparisonCurrentPeriod(baseSpec, state, todayISO)
  const previousPeriod = comparisonPeriodFor(currentPeriod, todayISO, spec.compare)
  if (previousPeriod === null)
    return buildBaseAnswer(baseSpec, state, todayISO, projection, budgets, triage, payCycleDays)

  const notes: string[] = []
  if (spec.scope === 'all') notes.push('Solo pagado; el registrado no está incluido.')

  return buildComparisonAnswer(
    {
      current: baseSpec,
      previous: { ...baseSpec, period: previousPeriod },
      currentPeriod,
      previousPeriod,
      notes,
    },
    state,
    todayISO,
    projection,
    budgets,
  )
}

function specComparisonPeriod(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
): QueryPeriod | null {
  try {
    const period = comparisonCurrentPeriod(spec, state, todayISO)
    if (typeof period.startISO !== 'string' || typeof period.endISO !== 'string') return null
    if (period.startISO > period.endISO) return null
    return period
  } catch {
    return null
  }
}

/**
 * Compares the answers of two independent specs, e.g. «compáralo con la
 * anterior» where each turn may have used a different period or view. Returns
 * null when either side is not movement-style or a period cannot be resolved.
 */
export function buildSpecComparison(
  current: QuerySpec,
  previous: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer | null {
  if (!MOVEMENT_STYLE_KINDS.has(current.kind) || !MOVEMENT_STYLE_KINDS.has(previous.kind)) {
    return null
  }

  const currentSpec = withoutCompare(current)
  const previousSpec = withoutCompare(previous)
  const currentPeriod = specComparisonPeriod(currentSpec, state, todayISO)
  const previousPeriod = specComparisonPeriod(previousSpec, state, todayISO)
  if (currentPeriod === null || previousPeriod === null) return null

  return buildComparisonAnswer(
    {
      current: currentSpec,
      previous: previousSpec,
      currentPeriod,
      previousPeriod,
    },
    state,
    todayISO,
    projection,
  )
}
