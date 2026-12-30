import { formatCOP, formatSpanishDate } from '../../domain/format'
import { movementBalance } from '../../domain/movementBalance'
import type { PocketId, TimelineEvent } from '../../domain/types'
import type { ResolvedColorScheme } from '../../theme/tokens'
import { matchesTimelineFilter, type TimelineFilterCriteria } from './timelineFilter'
import { type CalendarEvent, isLedgerRow } from './timelineHistory'

export interface MonthHeaderItemData {
  monthKey: string
  monthLabel: string
  eventCountLabel: string
  formattedNet: string
  netTone: 'positive' | 'negative' | 'neutral'
  scheme: ResolvedColorScheme
}

/**
 * Raw row data. Display strings and accessibility labels are derived by
 * `timelineRowText` inside the recycled row, so the list builder never pays to
 * format the whole 12-month horizon.
 */
export interface EventRowItemData {
  estimatedDate?: boolean
  eventKey: string
  ruleId?: string
  debtId?: string
  installmentsTotal?: number
  originalDateISO: string
  dateISO: string
  scheduledDateISO: string
  source: TimelineEvent['source']
  kind: TimelineEvent['kind']
  title: string
  category: string
  toPocketId?: TimelineEvent['toPocketId']
  /** Resolved destination pocket name for transfers; absent when there is no resolver. */
  toPocketName?: string
  amount: number
  balanceAfter: number | undefined
  paid: boolean
  /** True while the occurrence still owes a balance after partial payments. */
  partialPending?: boolean
  skipped: boolean
  isException: boolean
  canTogglePaid: boolean
  historicalAmountUnknown: boolean
  historicalDetailsUnknown: boolean
  scheme: ResolvedColorScheme
}

export interface TimelineRowText {
  dateShort: string
  subtitle: string
  dateAndSubtitle: string
  formattedAmount: string
  formattedBalanceAfter: string
  amountTone: 'income' | 'expense' | 'transfer'
  toggleA11yLabel?: string
  detailA11yLabel: string
  badgeText?: string
  badgeTone?: 'primary' | 'warning' | 'neutral'
}

export interface EmptyFilterItemData {
  filterLabel: string
  scheme: ResolvedColorScheme
}

export type TimelineListTypes = {
  monthHeader: MonthHeaderItemData
  eventRow: EventRowItemData
  emptyFilter: EmptyFilterItemData
}

export type TimelineListItem =
  | { key: string; type: 'monthHeader'; data: MonthHeaderItemData }
  | { key: string; type: 'eventRow'; data: EventRowItemData }
  | { key: string; type: 'emptyFilter'; data: EmptyFilterItemData }

interface CachedRow {
  event: CalendarEvent
  data: EventRowItemData
}

interface CachedHeader {
  netAmount: number
  hasUnknownAmount: boolean
  count: number
  scheme: ResolvedColorScheme
  data: MonthHeaderItemData
}

interface CachedEmptyFilter {
  filterLabel: string
  scheme: ResolvedColorScheme
  data: EmptyFilterItemData
}

/**
 * Mutable cache owned by one screen instance. Rows are keyed by the unique
 * occurrence key and keep the previous event so a commit can compare cheap
 * scalar fields instead of rebuilding the row.
 */
export interface TimelineBuildCache {
  rows: Map<string, CachedRow>
  headers: Map<string, CachedHeader>
  emptyFilter?: CachedEmptyFilter
}

export function createTimelineBuildCache(): TimelineBuildCache {
  return { rows: new Map(), headers: new Map() }
}

export interface BuildTimelineItemsOptions {
  recordedBalances?: ReadonlyMap<string, number>
  criteria: TimelineFilterCriteria
  /** Label of the selected filter option, used by the empty state. */
  selectedFilterLabel: string
  activeFilterSummary: string
  scheme: ResolvedColorScheme
  cache: TimelineBuildCache
  /** Resolves transfer destination names from the current state. */
  resolvePocketName?: PocketNameResolver
}

export type PocketNameResolver = (id: PocketId) => string

function transferDestinationLabel(
  data: EventRowItemData,
  resolvePocketName?: PocketNameResolver,
): string {
  const resolved = data.toPocketId ? resolvePocketName?.(data.toPocketId) : undefined
  const name = resolved ?? data.toPocketName
  if (name !== undefined && name !== '') return `A ${name}`
  // Legacy fallback for callers without a resolver (tests and benchmarks).
  if (data.toPocketId === 'remunerated') return 'A bolsillo remunerado'
  if (data.toPocketId === 'operating') return 'A cuenta operativa'
  return 'Transferencia'
}

function sourceLabel(data: EventRowItemData, resolvePocketName?: PocketNameResolver): string {
  switch (data.source) {
    case 'yield':
      return data.paid ? 'Rendimiento abonado' : 'Rendimiento estimado'
    case 'card_purchase': {
      const n = data.installmentsTotal ?? 1
      const quota = n === 1 ? '1 cuota' : `${n} cuotas`
      const cat = data.category.trim()
      if (!cat || cat.toLowerCase() === 'tarjeta') {
        return `Tarjeta (${quota})`
      }
      return `${cat} · Tarjeta (${quota})`
    }
    case 'debt':
      return 'Cuota deuda'
    case 'receivable':
      return data.paid
        ? data.kind === 'income'
          ? 'Cobro recibido'
          : 'Préstamo entregado'
        : 'Por cobrar'
    case 'transfer':
      return transferDestinationLabel(data, resolvePocketName)
    default:
      return data.category
  }
}

const rowTextCache = new WeakMap<
  EventRowItemData,
  { resolvePocketName?: PocketNameResolver; text: TimelineRowText }
>()

/**
 * Every visible string of one row, computed when the cell binds. Formatting 12
 * visible rows costs less than formatting the 2 000+ projected events, and
 * WeakMap caching keeps scroll-backs and warm re-binds O(1).
 */
export function timelineRowText(
  data: EventRowItemData,
  resolvePocketName?: PocketNameResolver,
): TimelineRowText {
  const cached = rowTextCache.get(data)
  if (cached && cached.resolvePocketName === resolvePocketName) return cached.text

  const isTransfer = data.kind === 'transfer'
  const isDeferred = data.scheduledDateISO !== data.dateISO
  const formattedAmount = data.historicalAmountUnknown
    ? 'Monto anterior\nno disponible'
    : isTransfer
      ? formatCOP(data.amount)
      : formatCOP(data.amount, { signed: true })

  let badgeText: string | undefined
  let badgeTone: 'primary' | 'warning' | 'neutral' | undefined
  if (data.estimatedDate) {
    badgeText = 'Fecha estimada'
    badgeTone = 'warning'
  } else if (data.source === 'card_purchase') {
    badgeText = 'Tarjeta'
    badgeTone = 'neutral'
  } else if (data.skipped) {
    badgeText = data.paid ? 'Omitido · Pagado' : 'Omitido'
    badgeTone = data.paid ? 'warning' : 'neutral'
  } else if (data.paid) {
    badgeText = data.historicalDetailsUnknown
      ? 'Pagado · Datos parciales'
      : isLedgerRow(data.eventKey)
        ? 'Registrado'
        : 'Pagado'
    badgeTone = data.historicalDetailsUnknown ? 'warning' : 'primary'
  } else if (data.isException) {
    badgeText = 'Excepción'
    badgeTone = 'warning'
  }

  const recorded = data.paid && data.estimatedDate !== undefined
  const dateShort = formatSpanishDate(recorded ? data.dateISO : data.scheduledDateISO, 'short')
  // Join only the parts that exist: a row without a category must not end in a dangling "·".
  const subtitle = [
    ...(isDeferred
      ? [
          recorded
            ? `Previsto ${formatSpanishDate(data.scheduledDateISO, 'short')}`
            : data.paid
              ? 'Previsto'
              : 'Vencido',
        ]
      : []),
    sourceLabel(data, resolvePocketName),
  ]
    .filter((part) => part !== '')
    .join(' · ')
  const formattedBalanceAfter =
    data.balanceAfter === undefined
      ? ''
      : `${data.paid ? 'Saldo' : 'Proyección'} ${formatCOP(data.balanceAfter)}`

  const result: TimelineRowText = {
    dateShort,
    subtitle,
    dateAndSubtitle: `${dateShort} · ${subtitle}`,
    formattedAmount,
    formattedBalanceAfter,
    amountTone: isTransfer ? 'transfer' : data.kind,
    ...(data.canTogglePaid
      ? {
          toggleA11yLabel: `${data.paid ? 'Marcar como pendiente' : 'Marcar como pagado'}: ${data.title}, ${dateShort}`,
        }
      : {}),
    detailA11yLabel: [
      `Ver detalle: ${data.title}`,
      dateShort,
      formattedAmount,
      formattedBalanceAfter,
      badgeText,
    ]
      .filter(Boolean)
      .join(', '),
    ...(badgeText !== undefined ? { badgeText } : {}),
    ...(badgeTone !== undefined ? { badgeTone } : {}),
  }
  rowTextCache.set(data, { resolvePocketName, text: result })
  return result
}

/**
 * Cheap field comparison for a row. Covers every input that can change any
 * rendered text, tone or accessibility label of the row.
 */
function isSameRowEvent(previous: CalendarEvent, next: CalendarEvent): boolean {
  return (
    previous.key === next.key &&
    previous.estimatedDate === next.estimatedDate &&
    previous.ruleId === next.ruleId &&
    previous.debtId === next.debtId &&
    previous.installmentsTotal === next.installmentsTotal &&
    previous.originalDateISO === next.originalDateISO &&
    previous.dateISO === next.dateISO &&
    previous.scheduledDateISO === next.scheduledDateISO &&
    previous.source === next.source &&
    previous.kind === next.kind &&
    previous.title === next.title &&
    previous.category === next.category &&
    previous.toPocketId === next.toPocketId &&
    previous.amount === next.amount &&
    previous.balanceAfter === next.balanceAfter &&
    previous.paid === next.paid &&
    previous.skipped === next.skipped &&
    previous.isException === next.isException &&
    Boolean(previous.historicalAmountUnknown) === Boolean(next.historicalAmountUnknown) &&
    Boolean(previous.historicalDetailsUnknown) === Boolean(next.historicalDetailsUnknown)
  )
}

function buildRowData(
  event: CalendarEvent,
  balanceAfter: number | undefined,
  canTogglePaid: boolean,
  scheme: ResolvedColorScheme,
  resolvePocketName?: PocketNameResolver,
): EventRowItemData {
  const toPocketName =
    event.source === 'transfer' && event.toPocketId
      ? resolvePocketName?.(event.toPocketId)
      : undefined
  return {
    eventKey: event.key,
    estimatedDate: event.estimatedDate,
    ruleId: event.ruleId,
    debtId: event.debtId,
    installmentsTotal: event.installmentsTotal,
    originalDateISO: event.originalDateISO,
    dateISO: event.dateISO,
    scheduledDateISO: event.scheduledDateISO,
    source: event.source,
    kind: event.kind,
    title: event.title,
    category: event.category,
    toPocketId: event.toPocketId,
    ...(toPocketName !== undefined ? { toPocketName } : {}),
    amount: event.amount,
    balanceAfter,
    paid: event.paid,
    ...(event.remainingAmount !== undefined && !event.paid ? { partialPending: true } : {}),
    skipped: event.skipped,
    isException: event.isException,
    canTogglePaid,
    historicalAmountUnknown: Boolean(event.historicalAmountUnknown),
    historicalDetailsUnknown: Boolean(event.historicalDetailsUnknown),
    scheme,
  }
}

const SIGNED_COP: { signed: true } = { signed: true }

/**
 * Pure list builder shared by the screen and the benchmark. It preserves the
 * grouping order (one header per month, events in projection order) and only
 * produces raw row data.
 *
 * With a warm cache only rows whose relevant content changed are rebuilt; the
 * rest keep the exact same data object, so the recycled list can skip binding
 * them.
 */
export function buildTimelineItems(
  events: readonly CalendarEvent[],
  options: BuildTimelineItemsOptions,
): TimelineListItem[] {
  const { criteria, selectedFilterLabel, activeFilterSummary, scheme, cache, resolvePocketName } =
    options

  if (events.length === 0) return []

  const firstDebtDates = new Map<string, string>()
  const unfiltered =
    criteria.filter === 'all' &&
    criteria.recordStatus === undefined &&
    criteria.overdueBeforeISO === undefined &&
    criteria.monthKey === undefined &&
    !criteria.category?.trim() &&
    criteria.range === undefined

  let filtered: readonly CalendarEvent[]
  if (unfiltered) {
    filtered = events
    for (const event of events) {
      if (event.source === 'debt' && event.debtId && !firstDebtDates.has(event.debtId)) {
        firstDebtDates.set(event.debtId, event.originalDateISO)
      }
    }
  } else {
    const matching: CalendarEvent[] = []
    for (const event of events) {
      if (event.source === 'debt' && event.debtId && !firstDebtDates.has(event.debtId)) {
        firstDebtDates.set(event.debtId, event.originalDateISO)
      }
      if (matchesTimelineFilter(event, criteria)) matching.push(event)
    }
    filtered = matching
  }

  if (filtered.length === 0) {
    const filterLabel = activeFilterSummary
      ? `${selectedFilterLabel} · ${activeFilterSummary}`
      : selectedFilterLabel
    const cached = cache.emptyFilter
    if (cached && cached.filterLabel === filterLabel && cached.scheme === scheme) {
      return [{ key: 'empty-filter', type: 'emptyFilter', data: cached.data }]
    }
    const data: EmptyFilterItemData = { filterLabel, scheme }
    cache.emptyFilter = { filterLabel, scheme, data }
    return [{ key: 'empty-filter', type: 'emptyFilter', data }]
  }

  const items: TimelineListItem[] = []
  let rowCount = 0
  let headerCount = 0

  let index = 0
  while (index < filtered.length) {
    const first = filtered[index]!
    const monthKey = first.dateISO.slice(0, 7)
    let end = index
    let netAmount = 0
    let hasUnknownAmount = false

    while (end < filtered.length && filtered[end]!.dateISO.startsWith(monthKey)) {
      const event = filtered[end]!
      if (event.kind !== 'transfer' && (!event.skipped || event.paid)) {
        if (event.historicalAmountUnknown) hasUnknownAmount = true
        else netAmount += event.amount
      }
      end++
    }

    const count = end - index
    const cachedHeader = cache.headers.get(monthKey)
    let headerData: MonthHeaderItemData
    if (
      cachedHeader &&
      cachedHeader.netAmount === netAmount &&
      cachedHeader.hasUnknownAmount === hasUnknownAmount &&
      cachedHeader.count === count &&
      cachedHeader.scheme === scheme
    ) {
      headerData = cachedHeader.data
    } else {
      headerData = {
        monthKey,
        monthLabel: formatSpanishDate(`${monthKey}-01`, 'monthYear'),
        eventCountLabel: `${count} ${count === 1 ? 'movimiento' : 'movimientos'}`,
        formattedNet: hasUnknownAmount
          ? 'Total no disponible'
          : formatCOP(netAmount, netAmount !== 0 ? SIGNED_COP : undefined),
        netTone: hasUnknownAmount
          ? 'neutral'
          : netAmount > 0
            ? 'positive'
            : netAmount < 0
              ? 'negative'
              : 'neutral',
        scheme,
      }
      cache.headers.set(monthKey, { netAmount, hasUnknownAmount, count, scheme, data: headerData })
    }
    items.push({ key: `month:${monthKey}`, type: 'monthHeader', data: headerData })
    headerCount++

    for (let i = index; i < end; i++) {
      const event = filtered[i]!
      const isBusinessPayroll = event.key.startsWith('bpayroll:') || event.key.startsWith('bpila:')
      const canTogglePaid =
        (event.source === 'rule' &&
          !isLedgerRow(event.key) &&
          !isBusinessPayroll &&
          (!event.skipped || event.paid)) ||
        (event.source === 'debt' &&
          !!event.debtId &&
          firstDebtDates.get(event.debtId) === event.originalDateISO)

      const cached = cache.rows.get(event.key)
      const balanceAfter = movementBalance(event, options.recordedBalances)
      const cachedPocketName =
        event.source === 'transfer' && event.toPocketId
          ? resolvePocketName?.(event.toPocketId)
          : undefined
      let rowData: EventRowItemData
      if (
        cached &&
        cached.data.scheme === scheme &&
        cached.data.balanceAfter === balanceAfter &&
        cached.data.canTogglePaid === canTogglePaid &&
        cached.data.toPocketName === cachedPocketName &&
        isSameRowEvent(cached.event, event)
      ) {
        rowData = cached.data
      } else {
        rowData = buildRowData(event, balanceAfter, canTogglePaid, scheme, resolvePocketName)
        cache.rows.set(event.key, { event, data: rowData })
      }
      items.push({ key: `event:${event.key}`, type: 'eventRow', data: rowData })
      rowCount++
    }

    index = end
  }

  // A filter change can hide cached rows; only then pay for a key sweep.
  if (cache.rows.size !== rowCount) {
    const visible = new Set<string>()
    for (const event of filtered) visible.add(event.key)
    for (const key of cache.rows.keys()) {
      if (!visible.has(key)) cache.rows.delete(key)
    }
  }
  if (cache.headers.size !== headerCount) {
    const visibleMonths = new Set<string>()
    for (const event of filtered) visibleMonths.add(event.dateISO.slice(0, 7))
    for (const key of cache.headers.keys()) {
      if (!visibleMonths.has(key)) cache.headers.delete(key)
    }
  }

  return items
}
