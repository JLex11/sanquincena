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

function clockLabel(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

export function buildHomeWidgetSnapshot(input: HomeWidgetSnapshotInput): HomeWidgetSnapshotV1 {
  const hideAmounts = input.hideAmounts ?? false
  const perDay = Math.max(0, Math.round(input.perDay))
  const totalBalance = Math.max(0, Math.round(input.totalBalance))
  const days = Math.max(0, Math.round(input.daysUntilNextPayday))

  return {
    schemaVersion: HOME_WIDGET_SCHEMA_VERSION,
    perDayText: hideAmounts ? '•••••' : formatCOP(perDay),
    perDayCaption: hideAmounts ? 'Montos ocultos' : 'por día',
    totalText: hideAmounts ? '•••••' : formatCOP(totalBalance, { compact: true }),
    paydayText: `Próximo pago: ${formatSpanishDate(input.nextPaydayISO, 'short')}`,
    daysText: days === 0 ? 'hoy' : days === 1 ? '1 día' : `${days} días`,
    statusLabel: STATUS_LABEL[input.status],
    statusTone: input.status,
    updatedAtText: `Actualizado ${clockLabel(input.now ?? new Date())}`,
    hideAmounts,
  }
}