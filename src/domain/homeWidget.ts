import { formatCOP, formatSpanishDate } from './format'
import type { SafeToSpendStatus } from './safeToSpend'

export const HOME_WIDGET_SCHEMA_VERSION = 1 as const

/**
 * Display-only payload for the home-screen widget. Amounts are preformatted by
 * the app so Kotlin/Swift never reimplement COP formatting or the available
 * calculation.
 */
export interface HomeWidgetSnapshotV1 {
  schemaVersion: typeof HOME_WIDGET_SCHEMA_VERSION
  perDayText: string
  perDayCaption: string
  totalText: string
  paydayText: string
  daysText: string
  statusLabel: string
  statusTone: SafeToSpendStatus
  updatedAtText: string
  hideAmounts: boolean
}

export interface HomeWidgetSnapshotInput {
  perDay: number
  totalBalance: number
  daysUntilNextPayday: number
  nextPaydayISO: string
  status: SafeToSpendStatus
  hideAmounts?: boolean
  /** Injectable for tests. */
  now?: Date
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

/** The widget never renders an inverted or invalid amount as negative. */
function nonNegativeInteger(value: number): number {
  const rounded = Math.round(value)
  return Number.isFinite(rounded) ? Math.max(0, rounded) : 0
}

/**
 * Builds the frozen V1 payload consumed by the Android widget. The available is
 * computed by `safeToSpend`; this function only formats it for display.
 *
 * `perDayText` stays in full COP because it is the hero number, while
 * `totalText` uses the compact format so it fits the secondary row.
 */
export function buildHomeWidgetSnapshot(input: HomeWidgetSnapshotInput): HomeWidgetSnapshotV1 {
  const hideAmounts = input.hideAmounts ?? false
  const perDay = nonNegativeInteger(input.perDay)
  const totalBalance = nonNegativeInteger(input.totalBalance)
  const days = nonNegativeInteger(input.daysUntilNextPayday)

  return {
    schemaVersion: HOME_WIDGET_SCHEMA_VERSION,
    perDayText: hideAmounts ? HIDDEN_AMOUNT : formatCOP(perDay),
    perDayCaption: hideAmounts ? 'Montos ocultos' : 'por día',
    totalText: hideAmounts ? HIDDEN_AMOUNT : formatCOP(totalBalance, { compact: true }),
    paydayText: `Próximo pago: ${formatSpanishDate(input.nextPaydayISO, 'short')}`,
    daysText: days === 0 ? 'hoy' : days === 1 ? '1 día' : `${days} días`,
    statusLabel: STATUS_LABEL[input.status],
    statusTone: input.status,
    updatedAtText: `Actualizado ${clockLabel(input.now ?? new Date())}`,
    hideAmounts,
  }
}
