import { daysInMonth } from '../format'
import { summarizeLedger } from '../ledger'
import {
  DEFAULT_REMUNERATED_POCKET_ID,
  getPocket,
  OPERATING_POCKET_ID,
  pocketBalance,
  primaryYieldPocket,
  totalPocketBalance,
} from '../pockets'
import type { FinancialState, ProjectionResult, TimelineEvent } from '../types'
import {
  ASSISTANT_BRIDGE_SCHEMA_VERSION,
  type AssistantDebtSnapshot,
  type AssistantPocketSnapshot,
  type AssistantPocketSnapshotItem,
  type AssistantSnapshotV1,
  type AssistantUpcomingItemSnapshot,
  DEFAULT_ASSISTANT_CATEGORIES,
} from './types'

const MAX_UPCOMING_ITEMS = 20

function monthBounds(todayISO: string): { monthISO: string; startISO: string; endISO: string } {
  const monthISO = todayISO.slice(0, 7)
  const year = Number.parseInt(todayISO.slice(0, 4), 10)
  const month = Number.parseInt(todayISO.slice(5, 7), 10)
  const lastDay =
    Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12
      ? daysInMonth(year, month)
      : 31
  const padDay = String(lastDay).padStart(2, '0')
  return {
    monthISO,
    startISO: `${monthISO}-01`,
    endISO: `${monthISO}-${padDay}`,
  }
}

function roundCOP(value: number): number {
  if (!Number.isFinite(value)) return 0
  const rounded = Math.round(value)
  return Object.is(rounded, -0) ? 0 : rounded
}

function collectCategories(state: FinancialState): string[] {
  const seen = new Set<string>()
  // Exact duplicates are common in a long ledger; skip the case fold for them.
  const rawSeen = new Set<string>()
  const result: string[] = []
  const add = (raw: string | undefined) => {
    const trimmed = raw?.trim()
    if (!trimmed) return
    if (rawSeen.has(trimmed)) return
    rawSeen.add(trimmed)
    const key = trimmed.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    result.push(trimmed)
  }

  for (const rule of state.rules) add(rule.category)
  for (const entry of state.ledger ?? []) add(entry.category)
  for (const fallback of DEFAULT_ASSISTANT_CATEGORIES) add(fallback)
  return result
}

function isUpcomingObligation(event: TimelineEvent): boolean {
  if (event.paid || event.skipped) return false
  if (event.kind === 'transfer') return false
  if (event.source === 'yield' || event.source === 'transfer') return false
  return Number.isFinite(event.amount) && Math.abs(event.amount) > 0
}

function safeRate(rateEA: number): number {
  return Number.isFinite(rateEA) ? rateEA : 0
}

/**
 * Legacy "remunerated" rate: the built-in rewarded pocket when it still exists
 * and is active, otherwise the first active pocket that actually yields.
 */
function legacyRemuneratedRateEA(state: FinancialState): number {
  const legacy = getPocket(state, DEFAULT_REMUNERATED_POCKET_ID)
  if (legacy && legacy.archived !== true && legacy.rateEA > 0) return safeRate(legacy.rateEA)
  const yieldPocket = primaryYieldPocket(state)
  return yieldPocket ? safeRate(yieldPocket.rateEA) : 0
}

function buildPocketItems(state: FinancialState): AssistantPocketSnapshotItem[] {
  return state.pockets.map((pocket) => ({
    id: pocket.id,
    name: pocket.name.trim() || 'Bolsillo',
    balance: roundCOP(pocket.balance),
    rateEA: safeRate(pocket.rateEA),
    archived: pocket.archived === true,
  }))
}

/**
 * Compatibility summary for the frozen native contract: `operatingBalance` is
 * the operating pocket and `totalBalance` the sum of active pockets, so
 * `remuneratedBalance` stays total minus operating as native expects.
 */
function buildPocketsSnapshot(state: FinancialState): AssistantPocketSnapshot {
  const operatingBalance = roundCOP(pocketBalance(state, OPERATING_POCKET_ID))
  const totalBalance = roundCOP(totalPocketBalance(state))
  const remuneratedBalance = roundCOP(totalBalance - operatingBalance)
  return {
    operatingBalance,
    remuneratedBalance,
    totalBalance,
    remuneratedRateEA: legacyRemuneratedRateEA(state),
    items: buildPocketItems(state),
  }
}

function buildDebtsSnapshot(state: FinancialState): AssistantDebtSnapshot[] {
  return state.debts
    .filter((debt) => debt.balance > 0)
    .map((debt) => ({
      id: debt.id,
      name: debt.name.trim() || 'Deuda',
      kind: debt.kind,
      balance: roundCOP(debt.balance),
      monthlyPayment: roundCOP(debt.monthlyPayment),
      paymentDay: debt.paymentDay,
    }))
    .sort((a, b) => a.paymentDay - b.paymentDay || a.name.localeCompare(b.name))
}

/**
 * Pure Read-Model snapshot for native system assistants (Android AppFunctions
 * and iOS App Intents). Keeps paid totals (from the ledger by effective date)
 * separate from pending commitments (from the projection by scheduled date).
 */
export function buildAssistantSnapshot(
  state: FinancialState,
  projection: ProjectionResult,
  todayISO: string,
  generatedAtISO: string = new Date().toISOString(),
): AssistantSnapshotV1 {
  const { monthISO, startISO, endISO } = monthBounds(todayISO)
  const paidMonth = summarizeLedger(state, startISO, endISO)

  let committedIncomePending = 0
  let committedExpensePending = 0
  const upcomingCandidates: AssistantUpcomingItemSnapshot[] = []

  for (const event of projection.timelineEvents) {
    if (!isUpcomingObligation(event)) continue
    const amount = roundCOP(Math.abs(event.amount))
    if (amount <= 0) continue

    const scheduled = event.scheduledDateISO
    if (scheduled.startsWith(monthISO) && event.source !== 'receivable') {
      if (event.kind === 'income') committedIncomePending += amount
      else committedExpensePending += amount
    }

    upcomingCandidates.push({
      key: event.key,
      title: event.title.trim() || event.category || 'Movimiento',
      kind: event.kind === 'income' ? 'income' : 'expense',
      source: event.source,
      amount,
      scheduledDateISO: scheduled,
      category: event.category.trim() || 'Otros',
      overdue: scheduled < todayISO,
    })
  }

  upcomingCandidates.sort(
    (a, b) =>
      a.scheduledDateISO.localeCompare(b.scheduledDateISO) || a.title.localeCompare(b.title),
  )

  const firstBreach = projection.floorBreaches[0]

  return {
    schemaVersion: ASSISTANT_BRIDGE_SCHEMA_VERSION,
    generatedAtISO,
    todayISO,
    pockets: buildPocketsSnapshot(state),
    liquidityFloor: roundCOP(state.liquidityFloor),
    floorBreach: firstBreach
      ? {
          dateISO: firstBreach.dateISO,
          projectedBalance: roundCOP(firstBreach.projectedTotal),
          deficit: roundCOP(firstBreach.deficit),
        }
      : null,
    currentMonth: {
      monthISO,
      paidIncome: roundCOP(paidMonth.income),
      paidExpense: roundCOP(paidMonth.expense),
      committedIncomePending: roundCOP(committedIncomePending),
      committedExpensePending: roundCOP(committedExpensePending),
    },
    categories: collectCategories(state),
    debts: buildDebtsSnapshot(state),
    upcomingItems: upcomingCandidates.slice(0, MAX_UPCOMING_ITEMS),
  }
}
