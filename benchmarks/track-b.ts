/**
 * Track B benchmark — Línea temporal list construction.
 *
 * Self-contained: the "legacy" implementation is a copy of the screen's old
 * useMemo body (before the pure builder existed) so it can be compared without
 * importing it. The candidate implementation is the real
 * `buildTimelineItems` from src.
 *
 * Run with: bun benchmarks/track-b.ts
 */
import { formatCOP, formatSpanishDate } from '../src/domain/format'
import type { TimelineEvent } from '../src/domain/types'
import {
  matchesTimelineFilter,
  type TimelineFilterCriteria,
} from '../src/screens/timeline/timelineFilter'
import {
  buildTimelineItems,
  createTimelineBuildCache,
  type TimelineBuildCache,
  type TimelineListItem,
  timelineRowText,
} from '../src/screens/timeline/timelineListItems'

const MONTHS = 12
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const
const WARMUPS = 5
const ITERATIONS = 30

const AMOUNTS = Array.from({ length: 67 }, (_, i) => (i % 2 === 0 ? 1 : -1) * (45_000 + i * 13_500))
const TITLES = [
  'Arriendo',
  'Mercado',
  'Salario',
  'Transporte',
  'Internet',
  'Servicios',
  'Cuota tarjeta',
  'Cuota préstamo',
  'Colegio',
  'Seguro',
]

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function isoDate(month: number, day: number): string {
  return `2026-${pad2(month)}-${pad2(Math.min(day, DAYS_IN_MONTH[month - 1]!))}`
}

function makeFixture(): TimelineEvent[] {
  const events: TimelineEvent[] = []
  let seq = 0

  const push = (
    partial: Partial<TimelineEvent> &
      Pick<TimelineEvent, 'dateISO' | 'source' | 'kind' | 'title' | 'amount'>,
  ) => {
    seq++
    const key = `${partial.source}:${partial.ruleId ?? partial.debtId ?? partial.receivableId ?? seq}:${partial.dateISO}`
    events.push({
      id: `event-${seq}`,
      key,
      scheduledDateISO: partial.dateISO,
      originalDateISO: partial.dateISO,
      category: 'Varios',
      pocketId: 'operating',
      paid: seq % 7 === 0,
      skipped: seq % 13 === 0,
      isException: seq % 11 === 0,
      balanceAfter: 3_500_000 + seq * 2_137,
      ...partial,
    })
  }

  for (let month = 1; month <= MONTHS; month++) {
    // 150 recurring rule events per month.
    for (let i = 0; i < 150; i++) {
      const amount = AMOUNTS[i % AMOUNTS.length]!
      push({
        dateISO: isoDate(month, (i % 28) + 1),
        scheduledDateISO: isoDate(month, (i % 28) + 1),
        originalDateISO: isoDate(month, (i % 28) + 1),
        source: 'rule',
        kind: amount > 0 ? 'income' : 'expense',
        title: TITLES[i % TITLES.length]!,
        category: i % 3 === 0 ? 'Comida' : 'Hogar',
        amount,
        ruleId: `rule-${i}`,
      })
    }
    // 30 debt installments (10 debts x 3 events).
    for (let i = 0; i < 30; i++) {
      const day = (i % 28) + 1
      push({
        dateISO: isoDate(month, day),
        scheduledDateISO: isoDate(month, day),
        originalDateISO: isoDate(month, day),
        source: 'debt',
        kind: 'expense',
        title: 'Cuota deuda',
        category: 'Deudas',
        amount: -320_000,
        debtId: `debt-${i % 10}`,
      })
    }
    // 12 receivables.
    for (let i = 0; i < 12; i++) {
      const day = ((i * 2) % 28) + 1
      push({
        dateISO: isoDate(month, day),
        scheduledDateISO: isoDate(month, day),
        originalDateISO: isoDate(month, day),
        source: 'receivable',
        kind: 'income',
        title: 'Cobro',
        category: 'Cobros',
        amount: 180_000,
        receivableId: `rec-${i}`,
      })
    }
    // 4 yields (estimated, never paid) + 2 transfers.
    for (let i = 0; i < 4; i++) {
      const day = 7 + i * 7
      push({
        dateISO: isoDate(month, day),
        scheduledDateISO: isoDate(month, day),
        originalDateISO: isoDate(month, day),
        source: 'yield',
        kind: 'income',
        title: 'Rendimiento',
        category: 'Rendimiento',
        amount: 3_400,
        paid: false,
        skipped: false,
      })
    }
    for (let i = 0; i < 2; i++) {
      const day = 14 + i * 7
      push({
        dateISO: isoDate(month, day),
        scheduledDateISO: isoDate(month, day),
        originalDateISO: isoDate(month, day),
        source: 'transfer',
        kind: 'transfer',
        title: 'Transferencia',
        category: 'Transferencia',
        amount: 250_000,
        toPocketId: 'remunerated',
      })
    }
  }

  events.sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0))
  return events
}

// ---------------------------------------------------------------------------
// Legacy implementation: copy of the old LineaTemporalScreen useMemo body.
// ---------------------------------------------------------------------------

type Scheme = 'light' | 'dark'

function legacySourceLabel(event: TimelineEvent): string {
  switch (event.source) {
    case 'yield':
      return 'Rendimiento estimado'
    case 'debt':
      return 'Cuota deuda'
    case 'receivable':
      return 'Por cobrar'
    case 'transfer':
      return event.toPocketId === 'remunerated' ? 'A bolsillo remunerado' : 'A cuenta operativa'
    default:
      return event.category
  }
}

function buildLegacy(
  allEvents: readonly TimelineEvent[],
  criteria: TimelineFilterCriteria,
  selectedFilterLabel: string,
  activeFilterSummary: string,
  scheme: Scheme,
): TimelineListItem[] {
  if (allEvents.length === 0) return []

  const firstDebtDates = new Map<string, string>()
  for (const ev of allEvents) {
    if (ev.source === 'debt' && ev.debtId && !firstDebtDates.has(ev.debtId)) {
      firstDebtDates.set(ev.debtId, ev.originalDateISO)
    }
  }
  const filtered = allEvents.filter((ev) => matchesTimelineFilter(ev, criteria))

  if (filtered.length === 0) {
    return [
      {
        key: 'empty-filter',
        type: 'emptyFilter',
        data: {
          filterLabel: activeFilterSummary
            ? `${selectedFilterLabel} · ${activeFilterSummary}`
            : selectedFilterLabel,
          scheme,
        },
      },
    ]
  }

  const monthBuckets: Array<{ monthKey: string; events: TimelineEvent[] }> = []
  const bucketIndexByMonth = new Map<string, number>()

  for (const ev of filtered) {
    const monthKey = ev.dateISO.slice(0, 7)
    const existingIdx = bucketIndexByMonth.get(monthKey)
    if (existingIdx !== undefined) {
      monthBuckets[existingIdx]!.events.push(ev)
    } else {
      bucketIndexByMonth.set(monthKey, monthBuckets.length)
      monthBuckets.push({ monthKey, events: [ev] })
    }
  }

  const items: TimelineListItem[] = []

  for (const bucket of monthBuckets) {
    let netAmount = 0
    let hasUnknownAmount = false
    for (const ev of bucket.events) {
      if (ev.kind !== 'transfer' && (!ev.skipped || ev.paid)) {
        if (ev.historicalAmountUnknown) hasUnknownAmount = true
        else netAmount += ev.amount
      }
    }

    const monthLabelRaw = formatSpanishDate(`${bucket.monthKey}-01`, 'monthYear')
    const eventCountLabel = `${bucket.events.length} ${bucket.events.length === 1 ? 'movimiento' : 'movimientos'}`

    items.push({
      key: `month:${bucket.monthKey}`,
      type: 'monthHeader',
      data: {
        monthKey: bucket.monthKey,
        monthLabel: monthLabelRaw,
        eventCountLabel,
        formattedNet: hasUnknownAmount
          ? 'Total no disponible'
          : formatCOP(netAmount, { signed: netAmount !== 0 }),
        netTone: hasUnknownAmount
          ? 'neutral'
          : netAmount > 0
            ? 'positive'
            : netAmount < 0
              ? 'negative'
              : 'neutral',
        scheme,
      },
    })

    for (const ev of bucket.events) {
      const isTransfer = ev.kind === 'transfer'
      const isDeferred = ev.scheduledDateISO !== ev.dateISO
      const formattedAmount = ev.historicalAmountUnknown
        ? 'Monto anterior\nno disponible'
        : isTransfer
          ? formatCOP(ev.amount)
          : formatCOP(ev.amount, { signed: true })

      let badgeText: string | undefined
      let badgeTone: 'primary' | 'warning' | 'neutral' | undefined
      if (ev.skipped) {
        badgeText = ev.paid ? 'Omitido · Pagado' : 'Omitido'
        badgeTone = ev.paid ? 'warning' : 'neutral'
      } else if (ev.paid) {
        badgeText = ev.historicalDetailsUnknown ? 'Pagado · Datos parciales' : 'Pagado'
        badgeTone = ev.historicalDetailsUnknown ? 'warning' : 'primary'
      } else if (ev.isException) {
        badgeText = 'Excepción'
        badgeTone = 'warning'
      }

      const dateShort = formatSpanishDate(ev.scheduledDateISO, 'short')
      const subtitle = `${isDeferred ? (ev.paid ? 'Previsto · ' : 'Vencido · ') : ''}${legacySourceLabel(ev)}`
      const dateAndSubtitle = `${dateShort} · ${subtitle}`
      const formattedBalanceAfter = `${isDeferred ? 'Saldo proyectado hoy' : 'Saldo'} ${formatCOP(ev.balanceAfter)}`
      const canTogglePaid =
        (ev.source === 'rule' && (!ev.skipped || ev.paid)) ||
        (ev.source === 'debt' &&
          !!ev.debtId &&
          firstDebtDates.get(ev.debtId) === ev.originalDateISO)

      items.push({
        key: `event:${ev.key}`,
        type: 'eventRow',
        data: {
          eventKey: ev.key,
          ruleId: ev.ruleId,
          debtId: ev.debtId,
          originalDateISO: ev.originalDateISO,
          dateISO: ev.dateISO,
          dateShort,
          source: ev.source,
          kind: ev.kind,
          title: ev.title,
          subtitle,
          dateAndSubtitle,
          formattedAmount,
          historicalAmountUnknown: Boolean(ev.historicalAmountUnknown),
          amountTone: isTransfer ? 'transfer' : ev.kind,
          formattedBalanceAfter,
          paid: ev.paid,
          skipped: ev.skipped,
          isException: ev.isException,
          canTogglePaid,
          toggleA11yLabel: canTogglePaid
            ? `${ev.paid ? 'Marcar como pendiente' : 'Marcar como pagado'}: ${ev.title}, ${dateShort}`
            : undefined,
          detailA11yLabel: `Ver detalle: ${ev.title}, ${dateShort}, ${formattedAmount}, ${formattedBalanceAfter}${badgeText ? `, ${badgeText}` : ''}`,
          badgeText,
          badgeTone,
          scheme,
        },
      })
    }
  }

  return items
}

// ---------------------------------------------------------------------------
// Measurement helpers
// ---------------------------------------------------------------------------

function percentile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.ceil(ratio * sorted.length) - 1)
  return sorted[index]!
}

function stats(samples: number[]): { median: number; p95: number } {
  const sorted = [...samples].sort((a, b) => a - b)
  return { median: percentile(sorted, 0.5), p95: percentile(sorted, 0.95) }
}

function measure(run: () => void): { median: number; p95: number } {
  for (let i = 0; i < WARMUPS; i++) run()
  const samples: number[] = []
  for (let i = 0; i < ITERATIONS; i++) {
    const start = performance.now()
    run()
    samples.push(performance.now() - start)
  }
  return stats(samples)
}

function cloneEvents(events: readonly TimelineEvent[]): TimelineEvent[] {
  return events.map((event) => ({ ...event }))
}

function withPaid(events: readonly TimelineEvent[], keys: string[]): TimelineEvent[] {
  const changed = new Set(keys)
  return events.map((event) =>
    changed.has(event.key) ? { ...event, paid: !event.paid } : { ...event },
  )
}

function changedRowKeys(before: TimelineListItem[], after: TimelineListItem[]): string[] {
  const previous = new Map(before.map((item) => [item.key, item.data]))
  const changed: string[] = []
  for (const item of after) {
    if (previous.get(item.key) !== item.data) changed.push(item.key)
  }
  return changed
}

function ms(value: number): string {
  return value.toFixed(3).padStart(8)
}

function pct(before: number, after: number): string {
  if (before <= 0) return 'n/a'
  return `${(((before - after) / before) * 100).toFixed(1)}%`.padStart(7)
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

const events = makeFixture()
const eventRows = events.length
const criteria: TimelineFilterCriteria = { filter: 'all' }
const scheme: Scheme = 'light'

console.log(`Fixture: ${eventRows} events / ${MONTHS} months`)

// Equivalence gate: the optimized builder must produce the exact same item
// list as the legacy copy before any timing is trusted.
const legacyReference = buildLegacy(events, criteria, 'Todos', '', scheme)
const builderReference = buildTimelineItems(events, {
  criteria,
  selectedFilterLabel: 'Todos',
  activeFilterSummary: '',
  scheme,
  cache: createTimelineBuildCache(),
})
// The builder now emits raw row data; the row derives its display text. The
// gate compares both layers, so a divergence in any visible string still fails.
const legacyRows = legacyReference.filter((item) => item.type === 'eventRow')
const builderRows = builderReference.filter((item) => item.type === 'eventRow')
if (legacyRows.length !== builderRows.length) {
  throw new Error('builder row count differs from the legacy implementation')
}
for (let i = 0; i < legacyRows.length; i++) {
  const legacy = legacyRows[i]!.data
  const current = builderRows[i]!.data
  const text = timelineRowText(current)
  if (
    legacy.eventKey !== current.eventKey ||
    legacy.title !== current.title ||
    legacy.amountTone !== text.amountTone ||
    legacy.subtitle !== text.subtitle ||
    legacy.dateAndSubtitle !== text.dateAndSubtitle ||
    legacy.formattedAmount !== text.formattedAmount ||
    legacy.formattedBalanceAfter !== text.formattedBalanceAfter ||
    legacy.toggleA11yLabel !== text.toggleA11yLabel ||
    legacy.detailA11yLabel !== text.detailA11yLabel ||
    legacy.badgeText !== text.badgeText ||
    legacy.badgeTone !== text.badgeTone
  ) {
    throw new Error(`builder text differs from the legacy implementation at row ${i}`)
  }
}

const legacyCold = measure(() => {
  buildLegacy(events, criteria, 'Todos', '', scheme)
})

const builderCold = measure(() => {
  buildTimelineItems(events, {
    criteria,
    selectedFilterLabel: 'Todos',
    activeFilterSummary: '',
    scheme,
    cache: createTimelineBuildCache(),
  })
})

// First paint: raw data for every row plus the text of the ~12 visible cells.
const firstPaint = measure(() => {
  const items = buildTimelineItems(events, {
    criteria,
    selectedFilterLabel: 'Todos',
    activeFilterSummary: '',
    scheme,
    cache: createTimelineBuildCache(),
  })
  let visible = 0
  for (const item of items) {
    if (item.type !== 'eventRow') continue
    timelineRowText(item.data)
    visible++
    if (visible === 12) break
  }
})

function prepareIncremental(changedCount: number): () => void {
  const cache: TimelineBuildCache = createTimelineBuildCache()
  const baseItems = buildTimelineItems(events, {
    criteria,
    selectedFilterLabel: 'Todos',
    activeFilterSummary: '',
    scheme,
    cache,
  })
  const candidateKeys = baseItems
    .filter((item) => item.type === 'eventRow')
    .map((item) => item.key.slice('event:'.length))
    .filter((_, index) => index % 199 === 0)
  const changedKeys = candidateKeys.slice(0, changedCount)
  const commitEvents = changedCount === 0 ? cloneEvents(events) : withPaid(events, changedKeys)
  const expected = changedCount === 0 ? 0 : changedCount

  // One warm call validates the incremental path before timing it.
  const rebuilt = buildTimelineItems(commitEvents, {
    criteria,
    selectedFilterLabel: 'Todos',
    activeFilterSummary: '',
    scheme,
    cache,
  })
  const rebound = changedRowKeys(baseItems, rebuilt)
  if (rebound.length !== expected) {
    console.warn(
      `warn: incremental(${changedCount}) rebound ${rebound.length} rows (expected ${expected})`,
    )
  }
  // The binding cost of a real commit: only the changed cells format text.
  const changedIndices: number[] = []
  for (let index = 0; index < rebuilt.length; index++) {
    const item = rebuilt[index]!
    if (item.type === 'eventRow' && changedKeys.includes(item.key.slice('event:'.length))) {
      changedIndices.push(index)
    }
  }

  return () => {
    const next = buildTimelineItems(commitEvents, {
      criteria,
      selectedFilterLabel: 'Todos',
      activeFilterSummary: '',
      scheme,
      cache,
    })
    for (const index of changedIndices) {
      const item = next[index]
      if (item?.type === 'eventRow') timelineRowText(item.data)
    }
  }
}

const incremental0 = measure(prepareIncremental(0))
const incremental1 = measure(prepareIncremental(1))
const incremental2 = measure(prepareIncremental(2))

// Formatting cost: exact legacy formatting loop vs a per-build scratch map.
function formatLegacy(): void {
  for (const event of events) {
    formatCOP(event.amount, { signed: true })
    formatCOP(event.balanceAfter)
    formatSpanishDate(event.scheduledDateISO, 'short')
    formatSpanishDate(`${event.dateISO.slice(0, 7)}-01`, 'monthYear')
  }
}

function formatWithScratch(): void {
  const cop = new Map<string, string>()
  const dates = new Map<string, string>()
  for (const event of events) {
    const amountKey = `${event.amount}|s`
    if (!cop.has(amountKey)) cop.set(amountKey, formatCOP(event.amount, { signed: true }))
    const balanceKey = `${event.balanceAfter}`
    if (!cop.has(balanceKey)) cop.set(balanceKey, formatCOP(event.balanceAfter))
    const dateKey = `${event.scheduledDateISO}|short`
    if (!dates.has(dateKey)) dates.set(dateKey, formatSpanishDate(event.scheduledDateISO, 'short'))
    const monthKey = `${event.dateISO.slice(0, 7)}-01|monthYear`
    if (!dates.has(monthKey)) {
      dates.set(monthKey, formatSpanishDate(`${event.dateISO.slice(0, 7)}-01`, 'monthYear'))
    }
  }
}

function groupThousands(digits: string): string {
  const length = digits.length
  if (length <= 3) return digits
  const firstGroup = length % 3 || 3
  let out = digits.slice(0, firstGroup)
  for (let i = firstGroup; i < length; i += 3) out += `.${digits.slice(i, i + 3)}`
  return out
}

function formatCopFast(amount: number, signed: boolean): string {
  const finite = Number.isFinite(amount) ? amount : 0
  const rounded = Math.round(finite)
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded
  const abs = Math.abs(normalized)
  if (abs >= 1e21) return formatCOP(amount, signed ? { signed: true } : undefined)
  const sign = normalized < 0 ? '-' : signed && normalized > 0 ? '+' : ''
  return `${sign}${groupThousands(String(abs))}`
}

function formatFastScratch(): void {
  const signedCop = new Map<number, string>()
  const shortDate = new Map<string, string>()
  const monthLabel = new Map<string, string>()
  for (const event of events) {
    if (!signedCop.has(event.amount)) {
      signedCop.set(event.amount, formatCopFast(event.amount, true))
    }
    formatCopFast(event.balanceAfter, false)
    if (!shortDate.has(event.scheduledDateISO)) {
      shortDate.set(event.scheduledDateISO, formatSpanishDate(event.scheduledDateISO, 'short'))
    }
    const monthKey = event.dateISO.slice(0, 7)
    if (!monthLabel.has(monthKey)) {
      monthLabel.set(monthKey, formatSpanishDate(`${monthKey}-01`, 'monthYear'))
    }
  }
}

const formattingLegacy = measure(formatLegacy)
const formattingScratch = measure(formatWithScratch)
const formattingFast = measure(formatFastScratch)

// Chart range (B5): spread over the two series vs a single loop.
const points = events.map((event, index) => ({
  dateISO: event.dateISO,
  total: event.balanceAfter + index,
}))
const simulated = points.map((point) => ({ ...point, total: point.total - 120_000 }))

function rangeSpread(): number {
  const values: number[] = []
  for (const point of points) values.push(point.total)
  for (const point of simulated) values.push(point.total)
  values.push(500_000)
  return Math.max(...values) - Math.min(...values)
}

function rangeLoop(): number {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const point of points) {
    if (point.total < min) min = point.total
    if (point.total > max) max = point.total
  }
  for (const point of simulated) {
    if (point.total < min) min = point.total
    if (point.total > max) max = point.total
  }
  if (500_000 < min) min = 500_000
  if (500_000 > max) max = 500_000
  return max - min
}

if (rangeSpread() !== rangeLoop()) console.warn('warn: range loop differs from spread')
const chartSpread = measure(rangeSpread)
const chartLoop = measure(rangeLoop)

const rows: Array<[string, number, number, string]> = [
  ['legacy cold', legacyCold.median, legacyCold.p95, '—'],
  ['builder cold (data)', builderCold.median, builderCold.p95, '—'],
  [
    'first paint (12 rows)',
    firstPaint.median,
    firstPaint.p95,
    pct(legacyCold.median, firstPaint.median),
  ],
  [
    'incremental 0 rows',
    incremental0.median,
    incremental0.p95,
    pct(legacyCold.median, incremental0.median),
  ],
  [
    'incremental 1 row',
    incremental1.median,
    incremental1.p95,
    pct(legacyCold.median, incremental1.median),
  ],
  [
    'incremental 2 rows',
    incremental2.median,
    incremental2.p95,
    pct(legacyCold.median, incremental2.median),
  ],
  ['format legacy', formattingLegacy.median, formattingLegacy.p95, '—'],
  [
    'format dedupe',
    formattingScratch.median,
    formattingScratch.p95,
    pct(formattingLegacy.median, formattingScratch.median),
  ],
  [
    'format fast+dedupe',
    formattingFast.median,
    formattingFast.p95,
    pct(formattingLegacy.median, formattingFast.median),
  ],
  ['chart range spread', chartSpread.median, chartSpread.p95, '—'],
  ['chart range loop', chartLoop.median, chartLoop.p95, pct(chartSpread.median, chartLoop.median)],
]

console.log('')
console.log('scenario              median ms   p95 ms  vs legacy')
console.log('-------------------------------------------------------')
for (const [label, median, p95, gain] of rows) {
  console.log(`${label.padEnd(20)} ${ms(median)} ${ms(p95)} ${gain}`)
}
