import { type Commitment, committedOutflows } from './commitments'
import { addDaysISO, daysBetweenISO, formatCOP, formatSpanishDate } from './format'
import {
  allocateCommitments,
  dailyAllowance,
  type SafeToSpendStatus,
  statusForAvailable,
} from './safeToSpend'
import type { DailyProjectionPoint } from './types'

export const HOME_WIDGET_SCHEMA_VERSION = 2 as const

/** Días futuros precalculados (mañana … +6) para que el widget no caduque sin abrir la app. */
const FUTURE_DAYS = 6
/** Máximo de puntos del gráfico de fondo: a este tamaño, más resolución es ruido. */
const MAX_CHART_POINTS = 31

export interface HomeWidgetNextPayment {
  amountText: string
  detailText: string
}

/**
 * Display-only payload for the home-screen widget. Amounts are preformatted by
 * the app so Kotlin/Swift never reimplement COP formatting or the available
 * calculation. V2 is additive: the Kotlin provider reads every new field with
 * optional accessors, so a V1 payload from an older build still renders.
 */
export interface HomeWidgetDaySnapshot {
  perDayText: string
  perDayCaption: string
  totalText: string
  paydayText: string
  daysText: string
  statusLabel: string
  statusTone: SafeToSpendStatus
  /** Total projected balance, today → next payday, min-max normalized to 0–100 for the background chart. */
  chart: number[]
  /** Elapsed share of the pay cycle, 0–100. */
  cycleProgressPct: number
  nextPayments: HomeWidgetNextPayment[]
  breakdownLines: string[]
}

export interface HomeWidgetSnapshotV2 extends HomeWidgetDaySnapshot {
  schemaVersion: typeof HOME_WIDGET_SCHEMA_VERSION
  updatedAtText: string
  hideAmounts: boolean
  /** Precomputed snapshots for tomorrow … +6 days; the provider picks by local date. */
  future: Array<HomeWidgetDaySnapshot & { dateISO: string }>
}

/** @deprecated V1 name kept for import compatibility; the shape is now V2. */
export type HomeWidgetSnapshotV1 = HomeWidgetSnapshotV2

export interface HomeWidgetSnapshotInput {
  available?: number
  estimatedCycle?: boolean
  perDay: number
  remainingToday?: number
  spentToday?: number
  totalBalance: number
  daysUntilNextPayday: number
  nextPaydayISO: string
  status: SafeToSpendStatus
  hideAmounts?: boolean
  /** Injectable for tests. */
  now?: Date
  /** Store today; overrides the date derived from `now`. */
  todayISO?: string
  /** Daily projection points (today → horizon) feeding chart, next payments and future days. */
  points?: readonly DailyProjectionPoint[]
  /** Decision view of the projection events, for next payments and future committed sums. */
  commitments?: readonly Commitment[]
  /** Pocket ids reserved for active goals. */
  goalPocketIds?: readonly string[]
  goalReserved?: number
  floor?: number
  committed?: number
  previousPaydayISO?: string
  calendarPaydaysISO?: readonly string[]
  upcomingPaydaysISO?: readonly string[]
  previousPaydaysISO?: readonly string[]
}

const STATUS_LABEL: Record<SafeToSpendStatus, string> = {
  ok: 'Sano',
  tight: 'Ajustado',
  short: 'Corto',
}

const HIDDEN_AMOUNT = '•••••'

function clockLabel(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

function isoFromDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** The widget never renders an inverted or invalid amount as negative. */
function nonNegativeInteger(value: number): number {
  const rounded = Math.round(value)
  return Number.isFinite(rounded) ? Math.max(0, rounded) : 0
}

/**
 * Min-max normalizes a projected-balance series to 0–100 integers. Fewer than
 * three points (payday today/tomorrow) or a flat series yields no chart: a
 * straight decorative line would invent a trend the money does not have.
 */
export function normalizedChartSeries(values: readonly number[]): number[] {
  const finite = values.filter((value) => Number.isFinite(value))
  const sampled =
    finite.length > MAX_CHART_POINTS
      ? finite.filter(
          (_, index) =>
            index % Math.ceil(finite.length / MAX_CHART_POINTS) === 0 ||
            index === finite.length - 1,
        )
      : finite
  if (sampled.length < 3) return []
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const value of sampled) {
    if (value < min) min = value
    if (value > max) max = value
  }
  if (!(max > min) || !Number.isFinite(min) || !Number.isFinite(max)) return []
  const span = max - min
  return sampled.map((value) => Math.round(((value - min) / span) * 100))
}

function whenLabel(dateISO: string, fromISO: string): string {
  const delta = daysBetweenISO(fromISO, dateISO)
  if (delta <= 0) return 'Hoy'
  if (delta === 1) return 'Mañana'
  return formatSpanishDate(dateISO, 'short')
}

/** Next two unpaid outflows on/after `fromISO`, soonest first. */
function nextPaymentsFor(
  commitments: readonly Commitment[] | undefined,
  fromISO: string,
  hideAmounts: boolean,
): HomeWidgetNextPayment[] {
  if (commitments === undefined || commitments.length === 0) return []
  // Canonical spendable-outflow rules (same exclusions as safeToSpend), no horizon cap.
  const upcoming = committedOutflows(commitments, {
    todayISO: fromISO,
    untilISO: '9999-12-31',
  }).sort((a, b) =>
    a.dateISO !== b.dateISO
      ? a.dateISO < b.dateISO
        ? -1
        : 1
      : a.scheduledDateISO !== b.scheduledDateISO
        ? a.scheduledDateISO < b.scheduledDateISO
          ? -1
          : 1
        : b.amount - a.amount,
  )
  return upcoming.slice(0, 2).map((c) => ({
    amountText: hideAmounts
      ? HIDDEN_AMOUNT
      : formatCOP(nonNegativeInteger(c.amount), { compact: true }),
    detailText: `${c.title || 'Pago'} · ${whenLabel(c.dateISO, fromISO)}`,
  }))
}

function cycleProgressPct(dateISO: string, calendar: readonly string[]): number {
  const nextIndex = calendar.findIndex((day) => day > dateISO)
  if (nextIndex <= 0) return 0
  const previousISO = calendar[nextIndex - 1]!
  const nextISO = calendar[nextIndex]!
  const span = daysBetweenISO(previousISO, nextISO)
  if (span <= 0) return 100
  const elapsed = Math.min(span, Math.max(0, daysBetweenISO(previousISO, dateISO)))
  return Math.round((elapsed / span) * 100)
}

function breakdownFor(
  goalReserved: number | undefined,
  floor: number | undefined,
  committed: number | undefined,
  hideAmounts: boolean,
): string[] {
  if (
    goalReserved === undefined ||
    floor === undefined ||
    committed === undefined ||
    !Number.isFinite(goalReserved) ||
    !Number.isFinite(floor) ||
    !Number.isFinite(committed)
  ) {
    return []
  }
  const line = (label: string, value: number): string => {
    if (hideAmounts) return `${label} ${HIDDEN_AMOUNT}`
    const amount = nonNegativeInteger(value)
    return amount === 0 ? `${label} $0` : `${label} −${formatCOP(amount, { compact: true })}`
  }
  return [
    line('Metas apartadas', goalReserved),
    line('Reserva', floor),
    line('Pagos pendientes', committed),
  ]
}

interface DayContentInput {
  available?: number
  estimatedCycle?: boolean
  projected?: boolean
  perDay: number
  remainingToday?: number
  spentToday?: number
  totalBalance: number
  daysUntilNextPayday: number
  nextPaydayISO: string
  status: SafeToSpendStatus
  hideAmounts: boolean
  chart: number[]
  cycleProgressPct: number
  nextPayments: HomeWidgetNextPayment[]
  breakdownLines: string[]
}

function buildDayContent(input: DayContentInput): HomeWidgetDaySnapshot {
  const days = nonNegativeInteger(input.daysUntilNextPayday)
  const total = Number.isFinite(input.totalBalance) ? Math.round(input.totalBalance) : 0
  const deficit = input.available !== undefined && input.available < 0
  const overDaily =
    !input.estimatedCycle &&
    !deficit &&
    !input.projected &&
    input.remainingToday !== undefined &&
    input.remainingToday < 0
  const spentWithinDaily =
    !input.estimatedCycle &&
    !deficit &&
    !input.projected &&
    input.remainingToday !== undefined &&
    (input.spentToday ?? 0) > 0 &&
    !overDaily
  const amount = input.estimatedCycle
    ? total
    : deficit
      ? Math.abs(input.available!)
      : overDaily
        ? nonNegativeInteger(Math.abs(input.remainingToday!))
        : spentWithinDaily
          ? nonNegativeInteger(Math.floor(input.remainingToday!))
          : nonNegativeInteger(Math.floor(input.perDay))
  const caption = input.estimatedCycle
    ? 'Saldo actual'
    : deficit
      ? 'Faltante'
      : overDaily
        ? 'de más hoy'
        : spentWithinDaily
          ? 'queda hoy'
          : days <= 1
            ? 'para hoy'
            : 'por día'
  return {
    perDayText: input.hideAmounts ? HIDDEN_AMOUNT : formatCOP(amount),
    perDayCaption: input.hideAmounts ? 'Montos ocultos' : caption,
    totalText: input.hideAmounts ? HIDDEN_AMOUNT : formatCOP(total, { compact: true }),
    paydayText: input.estimatedCycle
      ? 'Próximo pago'
      : `Próximo pago: ${formatSpanishDate(input.nextPaydayISO, 'short')}`,
    daysText: input.estimatedCycle
      ? 'Sin fecha'
      : days === 0
        ? 'hoy'
        : days === 1
          ? '1 día'
          : `${days} días`,
    statusLabel: input.projected
      ? 'Proyección'
      : input.estimatedCycle
        ? 'Hoy'
        : STATUS_LABEL[input.status],
    statusTone: input.status,
    chart: input.chart,
    cycleProgressPct: input.cycleProgressPct,
    nextPayments: input.nextPayments,
    breakdownLines: input.breakdownLines,
  }
}

/**
 * Daily projected totals from fromISO (inclusive) to untilISO (exclusive),
 * min-max normalized to 0-100 for a background chart. The payday point is
 * excluded: it is end-of-day balance (already includes the incoming salary)
 * and would flatten the whole series. Shared by the home-screen widget
 * snapshot and the Hoy hero card so both draw the same wave from the same
 * projection points.
 */
export function projectedChartSeries(
  points: readonly DailyProjectionPoint[],
  fromISO: string,
  untilISO: string,
): number[] {
  if (untilISO <= fromISO) return []
  const values = points
    .filter((point) => point.dateISO >= fromISO && point.dateISO < untilISO)
    .sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0))
    .map((point) => point.total)
  return normalizedChartSeries(values)
}

function chartSeriesFor(
  pointsByDate: ReadonlyMap<string, DailyProjectionPoint>,
  fromISO: string,
  untilISO: string,
): number[] {
  return projectedChartSeries([...pointsByDate.values()], fromISO, untilISO)
}

/**
 * Builds the frozen V2 payload consumed by the Android widget. The available
 * for today is computed by `safeToSpend` and arrives resolved; future days
 * reuse the same components (projected total − goal pockets − floor − pending
 * outflows until that day's payday) over the projection points, so the widget
 * stays honest for a week without opening the app. Kotlin never computes:
 * it picks the precomputed day for the local date and paints it.
 *
 * `perDayText` stays in full COP because it is the hero number, while
 * `totalText` uses the compact format so it fits the secondary row.
 */
export function buildHomeWidgetSnapshot(input: HomeWidgetSnapshotInput): HomeWidgetSnapshotV2 {
  const now = input.now ?? new Date()
  const hideAmounts = input.hideAmounts ?? false
  const todayISO = input.todayISO ?? isoFromDate(now)

  const pointsByDate = new Map<string, DailyProjectionPoint>()
  if (input.points !== undefined) {
    for (const point of input.points) pointsByDate.set(point.dateISO, point)
  }
  const goalPocketIds = new Set(input.goalPocketIds ?? [])
  const allPaydays = Array.from(
    new Set([
      ...(input.previousPaydaysISO ?? []),
      ...(input.previousPaydayISO !== undefined ? [input.previousPaydayISO] : []),
      input.nextPaydayISO,
      ...(input.upcomingPaydaysISO ?? []),
    ]),
  ).sort()
  // The spending period restarts on the scheduled date even when the
  // corresponding deposit was received early or is still pending today.
  const calendar = input.calendarPaydaysISO
    ? Array.from(
        new Set([
          ...(input.previousPaydayISO ? [input.previousPaydayISO] : []),
          ...input.calendarPaydaysISO,
        ]),
      ).sort()
    : allPaydays

  const main = buildDayContent({
    available: input.available,
    estimatedCycle: input.estimatedCycle,
    perDay: input.perDay,
    remainingToday: input.remainingToday,
    spentToday: input.spentToday,
    totalBalance: input.totalBalance,
    daysUntilNextPayday: input.daysUntilNextPayday,
    nextPaydayISO: input.nextPaydayISO,
    status: input.status,
    hideAmounts,
    chart:
      hideAmounts || input.estimatedCycle
        ? []
        : chartSeriesFor(pointsByDate, todayISO, input.nextPaydayISO),
    cycleProgressPct: input.estimatedCycle ? 0 : cycleProgressPct(todayISO, calendar),
    nextPayments: nextPaymentsFor(input.commitments, todayISO, hideAmounts),
    breakdownLines: input.estimatedCycle
      ? []
      : breakdownFor(input.goalReserved, input.floor, input.committed, hideAmounts),
  })

  const future: HomeWidgetSnapshotV2['future'] = []
  if (
    !input.estimatedCycle &&
    input.points !== undefined &&
    input.commitments !== undefined &&
    input.floor !== undefined
  ) {
    const floor = input.floor
    for (let offset = 1; offset <= FUTURE_DAYS; offset += 1) {
      const dateISO = addDaysISO(todayISO, offset)
      // Projection points are closing balances. Start before today's bills and income.
      const opening = pointsByDate.get(addDaysISO(dateISO, -1))
      if (opening === undefined || !pointsByDate.has(dateISO)) break
      const nextPaydayISO = allPaydays.find((d) => d >= dateISO)
      if (nextPaydayISO === undefined) break
      const goalBalances = new Map<string, number>()
      for (const pocketId of goalPocketIds) {
        const balance = opening.pocketBalances[pocketId]
        if (balance !== undefined && Number.isFinite(balance)) goalBalances.set(pocketId, balance)
      }
      let totalBalance = opening.total
      for (const c of input.commitments) {
        if (c.direction !== 'in') continue
        if (c.status !== 'pending' && c.status !== 'overdue') continue
        if (c.source === 'scenario' || c.source === 'yield') continue
        if (c.dateISO < todayISO || c.dateISO >= dateISO || c.dateISO >= input.nextPaydayISO) {
          continue
        }
        totalBalance -= c.amount
        const pocketBalance = goalBalances.get(c.pocketId)
        if (pocketBalance !== undefined) goalBalances.set(c.pocketId, pocketBalance - c.amount)
      }
      const { committed, goalReserved, available } = allocateCommitments(input.commitments, {
        totalBalance,
        floor,
        todayISO: dateISO,
        untilISO: nextPaydayISO,
        goalBalances,
      })
      const daysUntil = daysBetweenISO(dateISO, nextPaydayISO)
      const perDay = dailyAllowance(available, daysUntil)
      future.push({
        dateISO,
        ...buildDayContent({
          projected: true,
          available,
          perDay,
          totalBalance,
          daysUntilNextPayday: daysUntil,
          nextPaydayISO,
          status: statusForAvailable(available),
          hideAmounts,
          chart: hideAmounts ? [] : chartSeriesFor(pointsByDate, dateISO, nextPaydayISO),
          cycleProgressPct: cycleProgressPct(dateISO, calendar),
          nextPayments: nextPaymentsFor(input.commitments, dateISO, hideAmounts),
          breakdownLines: breakdownFor(goalReserved, floor, committed, hideAmounts),
        }),
      })
    }
  }

  return {
    schemaVersion: HOME_WIDGET_SCHEMA_VERSION,
    ...main,
    updatedAtText: `Actualizado ${clockLabel(now)}`,
    hideAmounts,
    future,
  }
}
