import { addDaysISO, daysInMonth, formatCOP, formatSpanishDate } from '../../format'
import type { FinancialState, ProjectionResult } from '../../types'
import { buildQueryLedger } from './ledger'
import { parseQueryPeriod } from './period'
import type {
  AnswerBreakdownRow,
  AnswerClarifySuggestion,
  AnswerEvent,
  AnswerFilter,
  ChatAnswer,
  QueryLedger,
  QueryLedgerEntry,
  QueryPeriod,
  QueryScope,
  QuerySpec,
} from './types'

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
  if (spec.kind === 'movements' || spec.kind === 'breakdown') {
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

function matchesCategory(entry: QueryLedgerEntry, category: string | undefined): boolean {
  if (!category) return true
  return entry.category.trim().toLowerCase() === category.trim().toLowerCase()
}

function matchesPocket(entry: QueryLedgerEntry, pocketId: QuerySpec['pocketId']): boolean {
  if (!pocketId) return true
  return entry.pocketId === pocketId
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
  if (spec.category) filter.category = spec.category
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

function movementSuggestions(todayISO: string, period?: QueryPeriod): AnswerClarifySuggestion[] {
  const suggestions: AnswerClarifySuggestion[] = [
    { label: 'Incluir pendientes', patch: { scope: 'all' } },
  ]
  if (period?.id === 'last_month') {
    suggestions.push({ label: 'Este mes', patch: { period: monthToDatePeriod(todayISO) } })
    return suggestions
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

function buildMovements(spec: QuerySpec, state: FinancialState, todayISO: string): ChatAnswer {
  const period = resolvePeriod(spec, state, todayISO)
  const scope = spec.scope ?? 'paid'
  const movementKind = spec.movementKind

  const paidLedger =
    scope === 'registered'
      ? undefined
      : buildQueryLedger(state, period.startISO, period.endISO, 'paid', todayISO)
  const registeredLedger =
    scope === 'paid' && movementKind === 'income'
      ? undefined
      : buildQueryLedger(state, period.startISO, period.endISO, 'registered', todayISO)

  const paidEntries = (paidLedger?.entries ?? []).filter(
    (entry) => matchesCategory(entry, spec.category) && matchesPocket(entry, spec.pocketId),
  )
  const registeredEntries = (registeredLedger?.entries ?? []).filter(
    (entry) => matchesCategory(entry, spec.category) && matchesPocket(entry, spec.pocketId),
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
      title: 'Sin movimientos',
      body: noRowsBody(scope, movementKind, period.label),
      suggestions: movementSuggestions(todayISO, period),
    }
  }

  const caption = movementCaption(
    primaryCountRows.length,
    scope === 'registered' ? 'registered' : 'paid',
  )
  const title =
    movementKind === 'income' ? 'Ingresos' : movementKind === 'expense' ? 'Gastos' : 'Movimientos'
  const scopeLabel =
    scope === 'paid' ? 'Pagado' : scope === 'registered' ? 'Registrado' : 'Pagado + registrado'

  let secondary: { label: string; amount: number; caption?: string } | undefined
  if (scope === 'paid' && movementKind !== 'income') {
    const pendingExpenses = registeredEntries.filter((entry) => bucketOf(entry) === 'expense')
    if (pendingExpenses.length > 0) {
      secondary = {
        label: 'Registrado sin pagar',
        amount: bucketTotal(pendingExpenses, 'expense'),
        caption: plural(pendingExpenses.length, 'movimiento', 'movimientos'),
      }
    }
  } else if (scope === 'all' && registeredRows.length > 0) {
    secondary = {
      label: 'Registrado',
      amount: amountFor(registeredRows, movementKind),
      caption: plural(registeredRows.length, 'movimiento', 'movimientos'),
    }
  }

  const footnote = omissionsFootnote(
    mergeOmissions(paidLedger?.omissions, registeredLedger?.omissions),
  )

  const answer: ChatAnswer = {
    kind: 'metric',
    title,
    overline: `${period.label} · ${scopeLabel}`,
    amount: primaryAmount,
    caption,
    filter: baseFilter(spec, period, scope, movementKind),
    scope,
  }
  if (secondary) answer.secondary = secondary
  if (footnote) answer.footnote = footnote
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
    suggestions: movementSuggestions(todayISO, period),
  }
}

interface GroupedBreakdown {
  rows: Array<{ label: string; amount: number }>
  total: number
  categoryCount: number
}

/** Single grouping pass shared by paid, registered and split breakdowns. */
function groupLedgerByCategory(
  entries: readonly QueryLedgerEntry[],
  spec: QuerySpec,
  movementKind: MovementBucket,
): GroupedBreakdown | null {
  const grouped = new Map<string, number>()
  for (const entry of entries) {
    if (bucketOf(entry) !== movementKind) continue
    if (!matchesCategory(entry, spec.category)) continue
    if (!matchesPocket(entry, spec.pocketId)) continue
    const category = entry.category.trim() === '' ? 'Sin categoría' : entry.category
    const magnitude = entryMagnitude(entry)
    const previous = grouped.get(category) ?? 0
    grouped.set(category, previous + (entry.isReversal ? -magnitude : magnitude))
  }

  const categories = [...grouped.entries()]
    .map(([label, amount]) => ({ label, amount: finiteOrZero(amount) }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'es'))

  if (categories.length === 0) return null

  const top = categories.slice(0, MAX_BREAKDOWN_ROWS)
  const rest = categories.slice(MAX_BREAKDOWN_ROWS)
  const rows = top.map((row) => ({ ...row }))
  if (rest.length > 0) {
    rows.push({ label: 'Otros', amount: safeSum(rest.map((row) => row.amount)) })
  }
  return {
    rows,
    total: safeSum(rows.map((row) => row.amount)),
    categoryCount: categories.length,
  }
}

function breakdownRows(grouped: GroupedBreakdown, filterBase: AnswerFilter): AnswerBreakdownRow[] {
  return grouped.rows.map((row) => {
    const share = grouped.total > 0 ? Math.min(1, Math.max(0, row.amount / grouped.total)) : 0
    const filter: AnswerFilter = { ...filterBase }
    if (row.label !== 'Otros') filter.category = row.label
    return { label: row.label, amount: row.amount, share, filter }
  })
}

function breakdownCaption(grouped: GroupedBreakdown, period: QueryPeriod): string {
  return `${plural(grouped.categoryCount, 'categoría', 'categorías')} · ${period.label}`
}

function buildBreakdown(spec: QuerySpec, state: FinancialState, todayISO: string): ChatAnswer {
  const period = resolvePeriod(spec, state, todayISO)
  const scope = spec.scope ?? 'paid'
  const movementKind: MovementBucket = spec.movementKind === 'income' ? 'income' : 'expense'
  const title = movementKind === 'income' ? 'En qué ingresé' : 'En qué gasté'

  if (scope === 'all') {
    const paidLedger = buildQueryLedger(state, period.startISO, period.endISO, 'paid', todayISO)
    const registeredLedger = buildQueryLedger(
      state,
      period.startISO,
      period.endISO,
      'registered',
      todayISO,
    )
    const paidGrouped = groupLedgerByCategory(paidLedger.entries, spec, movementKind)
    const registeredGrouped = groupLedgerByCategory(registeredLedger.entries, spec, movementKind)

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

    return {
      kind: 'breakdown',
      title,
      total: paidRowsGrouped.total,
      scope: 'all',
      rows: breakdownRows(paidRowsGrouped, baseFilter(spec, period, 'paid', movementKind)),
      caption: breakdownCaption(paidRowsGrouped, period),
      secondary: {
        scope: 'registered',
        total: registeredRowsGrouped.total,
        rows: breakdownRows(
          registeredRowsGrouped,
          baseFilter(spec, period, 'registered', movementKind),
        ),
        caption: breakdownCaption(registeredRowsGrouped, period),
      },
      footnote: notes.join(' · '),
    }
  }

  if (scope === 'paid') {
    const paidLedger = buildQueryLedger(state, period.startISO, period.endISO, 'paid', todayISO)
    const paidGrouped = groupLedgerByCategory(paidLedger.entries, spec, movementKind)
    const registeredLedger = buildQueryLedger(
      state,
      period.startISO,
      period.endISO,
      'registered',
      todayISO,
    )
    const registeredGrouped = groupLedgerByCategory(registeredLedger.entries, spec, movementKind)

    if (paidGrouped === null && registeredGrouped === null) {
      return breakdownClarify(scope, movementKind, period, todayISO)
    }

    const paidSafe = paidGrouped ?? { rows: [], total: 0, categoryCount: 0 }
    const notes: string[] = []
    const omissionNote = omissionsFootnote(
      mergeOmissions(paidLedger.omissions, registeredLedger.omissions),
    )
    if (omissionNote) notes.push(omissionNote)

    const answer: ChatAnswer = {
      kind: 'breakdown',
      title,
      total: paidSafe.total,
      scope: 'paid',
      rows: breakdownRows(paidSafe, baseFilter(spec, period, 'paid', movementKind)),
      caption: breakdownCaption(paidSafe, period),
    }
    if (registeredGrouped !== null) {
      answer.secondary = {
        scope: 'registered',
        total: registeredGrouped.total,
        rows: breakdownRows(
          registeredGrouped,
          baseFilter(spec, period, 'registered', movementKind),
        ),
        caption: breakdownCaption(registeredGrouped, period),
      }
      notes.push('Pagado y registrado se muestran por separado.')
    }
    if (notes.length > 0) answer.footnote = notes.join(' · ')
    return answer
  }

  const ledger = buildQueryLedger(state, period.startISO, period.endISO, scope, todayISO)
  const grouped = groupLedgerByCategory(ledger.entries, spec, movementKind)
  if (grouped === null) {
    return breakdownClarify(scope, movementKind, period, todayISO)
  }

  const notes: string[] = []
  const omissionNote = omissionsFootnote(ledger.omissions)
  if (omissionNote) notes.push(omissionNote)

  const answer: ChatAnswer = {
    kind: 'breakdown',
    title,
    total: grouped.total,
    scope,
    rows: breakdownRows(grouped, baseFilter(spec, period, scope, movementKind)),
    caption: breakdownCaption(grouped, period),
  }
  if (notes.length > 0) answer.footnote = notes.join(' · ')
  return answer
}

function buildBalance(state: FinancialState): ChatAnswer {
  const operating = finiteOrZero(state.pockets.operatingBalance)
  const remunerated = finiteOrZero(state.pockets.remuneratedBalance)
  const total = finiteOrZero(operating + remunerated)
  return {
    kind: 'metric',
    title: 'Saldo real',
    overline: 'Hoy',
    amount: total,
    caption: `Operativa ${formatCOP(operating)} · Remunerada ${formatCOP(remunerated)}`,
    filter: {},
  }
}

function findNextDebtPayment(
  projection: ProjectionResult,
  state: FinancialState,
  todayISO: string,
): { dateISO: string; amount: number; debtName: string } | undefined {
  let candidate: ProjectionResult['timelineEvents'][number] | undefined
  for (const event of projection.timelineEvents ?? []) {
    if (event.source !== 'debt') continue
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
  return {
    dateISO: candidate.dateISO,
    amount: Math.abs(finiteOrZero(candidate.amount)),
    debtName: debt?.name ?? candidate.title,
  }
}

function buildDebts(
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const debts = state.debts.filter((debt) => debt.active && finiteOrZero(debt.balance) > 0)
  if (debts.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin deudas',
      body: 'No tienes deudas activas con saldo pendiente.',
      suggestions: [],
    }
  }

  const rows = debts.map((debt) => ({
    debtId: debt.id,
    name: debt.name,
    balance: finiteOrZero(debt.balance),
    monthlyPayment: finiteOrZero(debt.monthlyPayment),
  }))
  const total = safeSum(rows.map((row) => row.balance))
  const answer: ChatAnswer = {
    kind: 'debts',
    title: 'Deudas',
    total,
    rows,
    caption: plural(rows.length, 'deuda activa', 'deudas activas'),
  }
  const nextPayment = findNextDebtPayment(projection, state, todayISO)
  if (nextPayment) answer.nextPayment = nextPayment
  return answer
}

function buildReceivables(state: FinancialState): ChatAnswer {
  const receivables = state.receivables
    .filter((receivable) => !receivable.collected && finiteOrZero(receivable.amount) > 0)
    .slice()
    .sort(
      (a, b) =>
        a.expectedDateISO.localeCompare(b.expectedDateISO) ||
        a.debtor.localeCompare(b.debtor, 'es'),
    )

  if (receivables.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin cobros pendientes',
      body: 'No tienes cuentas por cobrar pendientes.',
      suggestions: [],
    }
  }

  const rows = receivables.map((receivable) => ({
    receivableId: receivable.id,
    debtor: receivable.debtor,
    title: receivable.title,
    amount: finiteOrZero(receivable.amount),
    expectedDateISO: receivable.expectedDateISO,
  }))
  return {
    kind: 'receivables',
    title: 'Por cobrar',
    total: safeSum(rows.map((row) => row.amount)),
    rows,
    caption: plural(rows.length, 'cobro pendiente', 'cobros pendientes'),
  }
}

function buildUpcoming(
  spec: QuerySpec,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const horizon = finiteHorizon(spec.horizonDays)
  const startISO = spec.period?.startISO ?? todayISO
  const endISO = spec.period?.endISO ?? addDaysISO(todayISO, horizon - 1)
  const movementKind: MovementBucket = spec.movementKind === 'income' ? 'income' : 'expense'

  const events = (projection.timelineEvents ?? [])
    .filter((event) => event.source === 'rule' || event.source === 'debt')
    .filter((event) => !event.paid && !event.skipped)
    .filter((event) => event.scheduledDateISO >= startISO && event.scheduledDateISO <= endISO)
    .filter((event) => event.kind === movementKind)
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO) || a.key.localeCompare(b.key))

  if (events.length === 0) {
    const noun = movementKind === 'income' ? 'ingresos' : 'pagos'
    return {
      kind: 'clarify',
      title: movementKind === 'income' ? 'Sin ingresos próximos' : 'Sin pagos próximos',
      body: `No hay ${noun} programados en los próximos ${horizon} días.`,
      suggestions: [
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
    category: event.category,
    amount: Math.abs(finiteOrZero(event.amount)),
    kind: event.kind === 'income' ? 'income' : 'expense',
    source: event.source === 'debt' ? 'debt' : 'rule',
    recordStatus: 'pending',
    unknownAmount: event.historicalAmountUnknown === true,
  }))

  return {
    kind: 'events',
    title: movementKind === 'income' ? 'Próximos ingresos' : 'Próximos pagos',
    events: visibleEvents,
    total,
    hasMore: events.length > MAX_UPCOMING_EVENTS,
    filter: {
      period: { startISO, endISO },
      scope: 'registered',
      kind: movementKind,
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

  const points = (projection.points ?? []).filter(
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
  const breaches = (projection.floorBreaches ?? []).filter(
    (breach) => breach.dateISO >= todayISO && breach.dateISO <= endISO,
  ).length

  return {
    kind: 'projection',
    title: 'Cómo voy',
    endBalance: finiteOrZero(last.total),
    endDateISO: last.dateISO,
    lowest: { dateISO: lowest.dateISO, total: finiteOrZero(lowest.total) },
    points: samplePoints(points, MAX_PROJECTION_POINTS).map((point) => ({
      dateISO: point.dateISO,
      total: finiteOrZero(point.total),
    })),
    breaches,
    caption: `Proyección hasta el ${formatSpanishDate(last.dateISO, 'short')}`,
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

function buildTrend(spec: QuerySpec, state: FinancialState, todayISO: string): ChatAnswer {
  const period =
    spec.period !== undefined ? resolvePeriod(spec, state, todayISO) : trendDefaultPeriod(todayISO)
  if (period.startISO > period.endISO) return trendClarify()
  const monthSlots = trendMonthList(period)
  if (monthSlots === null) return trendClarify()

  // 'all' means "both sources" for other cards; a trend is a single series.
  // Keep paid as the displayed series and say registered is left out.
  const dataScope: 'paid' | 'registered' = spec.scope === 'registered' ? 'registered' : 'paid'
  const ledger = buildQueryLedger(state, period.startISO, period.endISO, dataScope, todayISO)

  const buckets = new Map<string, { income: number; expense: number }>()
  for (const slot of monthSlots) {
    buckets.set(slot.monthISO, { income: 0, expense: 0 })
  }
  for (const entry of ledger.entries) {
    if (!matchesCategory(entry, spec.category)) continue
    if (!matchesPocket(entry, spec.pocketId)) continue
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
    title: 'Tendencia',
    scope: dataScope,
    months,
    caption: `${period.label} · ${scopeLabel}`,
    filter: baseFilter(spec, period, dataScope, spec.movementKind),
  }
  if (notes.length > 0) answer.footnote = notes.join(' · ')
  return answer
}

/** Builds a frozen answer from a query contract. Pure and deterministic. */
export function buildAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  if (spec.kind === 'movements') return buildMovements(spec, state, todayISO)
  if (spec.kind === 'trend') return buildTrend(spec, state, todayISO)
  if (spec.kind === 'breakdown') return buildBreakdown(spec, state, todayISO)
  if (spec.kind === 'balance') return buildBalance(state)
  if (spec.kind === 'debts') return buildDebts(state, todayISO, projection)
  if (spec.kind === 'receivables') return buildReceivables(state)
  if (spec.kind === 'upcoming') return buildUpcoming(spec, todayISO, projection)
  return buildProjection(spec, todayISO, projection)
}
