import type { DebtKind, MovementKind, PocketId, TimelineEventSource } from '../types'

export const ASSISTANT_BRIDGE_SCHEMA_VERSION = 1 as const

export const DEFAULT_ASSISTANT_CATEGORIES: readonly string[] = [
  'Comida',
  'Transporte',
  'Vivienda',
  'Servicios',
  'Ocio',
  'Salud',
  'Educacion',
  'Ingresos',
  'Otros',
]

export interface AssistantPocketSnapshotItem {
  id: PocketId
  name: string
  balance: number
  rateEA: number
  archived: boolean
}

/**
 * Legacy-compatible pocket summary. `operatingBalance` is the operating pocket,
 * `totalBalance` sums the active pockets and `remuneratedBalance` is everything
 * outside operating, so native payload readers keep working with dynamic pockets.
 */
export interface AssistantPocketSnapshot {
  operatingBalance: number
  remuneratedBalance: number
  totalBalance: number
  remuneratedRateEA: number
  /** Additive: every pocket, archived included. Older payloads may omit it. */
  items?: AssistantPocketSnapshotItem[]
}

export interface AssistantFloorBreachSnapshot {
  dateISO: string
  projectedBalance: number
  deficit: number
}

export interface AssistantMonthSummarySnapshot {
  monthISO: string
  paidIncome: number
  paidExpense: number
  committedIncomePending: number
  committedExpensePending: number
}

export interface AssistantUpcomingItemSnapshot {
  key: string
  title: string
  kind: MovementKind
  source: TimelineEventSource
  amount: number
  scheduledDateISO: string
  category: string
  overdue: boolean
}

export interface AssistantDebtSnapshot {
  id: string
  name: string
  kind: DebtKind
  balance: number
  monthlyPayment: number
  paymentDay: number
}

export interface AssistantSnapshotV1 {
  schemaVersion: typeof ASSISTANT_BRIDGE_SCHEMA_VERSION
  generatedAtISO: string
  todayISO: string
  pockets: AssistantPocketSnapshot
  liquidityFloor: number
  floorBreach: AssistantFloorBreachSnapshot | null
  currentMonth: AssistantMonthSummarySnapshot
  categories: string[]
  debts: AssistantDebtSnapshot[]
  upcomingItems: AssistantUpcomingItemSnapshot[]
}

export type AssistantCommandSource = 'android_appfunction' | 'ios_appintent'

export interface RegisterMovementCommand {
  version: typeof ASSISTANT_BRIDGE_SCHEMA_VERSION
  id: string
  type: 'register_movement'
  createdAtISO: string
  source: AssistantCommandSource
  kind: MovementKind
  amount: number
  title: string
  category: string
  pocketId: PocketId
  dateISO: string
  affectBalance: boolean
}

export type DebtPaymentMode = 'installment' | 'extra'

export interface RegisterDebtPaymentCommand {
  version: typeof ASSISTANT_BRIDGE_SCHEMA_VERSION
  id: string
  type: 'register_debt_payment'
  createdAtISO: string
  source: AssistantCommandSource
  debtId?: string
  debtName?: string
  mode: DebtPaymentMode
  /** Positive COP amount. Required for extra payments; optional custom amount for installments. */
  amount?: number
  dateISO: string
  deductFromOperating: boolean
}

export type AssistantCommandV1 = RegisterMovementCommand | RegisterDebtPaymentCommand
