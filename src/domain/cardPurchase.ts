import { generateDebtSchedule } from './amortization'
import { firstDueDateForPurchase } from './cardBilling'
import { blockPreviousDebtPaymentReversals } from './debtPayment'
import { daysBetweenISO } from './format'
import { appendLedgerEntry } from './ledger'
import { operatingBalance as getOperatingBalance } from './pockets'
import { projectCashFlow } from './projection'
import type { CardInstallmentPlan, FinancialState } from './types'

export interface CardPurchaseInput {
  debtId: string
  title: string
  amount: number
  category: string
  purchaseDateISO: string
  installmentsTotal: number
  interestFree?: boolean
  annualRateEA?: number
}

export type CardPurchaseResult =
  | { ok: true; state: FinancialState; plan: CardInstallmentPlan }
  | { ok: false; error: string }

function findOpenCardPurchase(
  state: FinancialState,
  debtId: string,
  planId: string,
): string | undefined {
  const entries = state.ledger ?? []
  const reversed = new Set<string>()
  for (const entry of entries) {
    if (entry.kind === 'card_purchase_reversal' && entry.reversesId) {
      reversed.add(entry.reversesId)
    }
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!
    if (
      entry.kind === 'card_purchase' &&
      entry.sourceId === debtId &&
      entry.sourceRecordId === planId &&
      !reversed.has(entry.id)
    ) {
      return entry.id
    }
  }
  return undefined
}

/**
 * Records a purchase charged to a credit card:
 * - Increases `debt.balance` and adds a `CardInstallmentPlan` anchored to `cutoffDay -> paymentDay`.
 * - Does NOT touch `operatingBalance` today (cash outflow occurs on `paymentDay`).
 * - Appends a `card_purchase` ledger entry with `pocketDeltas: {}, cashAffected: false`
 *   so it appears in expense history and category breakdowns without double counting.
 */
export function recordCardPurchaseInState(
  state: FinancialState,
  input: CardPurchaseInput,
  planId: string,
  todayISO: string,
): CardPurchaseResult {
  const debt = state.debts.find((d) => d.id === input.debtId)
  if (debt?.kind !== 'credit_card') {
    return { ok: false, error: 'Selecciona una tarjeta de crédito válida.' }
  }
  const title = input.title.trim()
  if (title.length === 0) {
    return { ok: false, error: 'Ingresa un nombre para la compra.' }
  }
  const amount = Number.isFinite(input.amount) ? Math.round(input.amount) : 0
  if (amount <= 0) {
    return { ok: false, error: 'El monto debe ser mayor a $0.' }
  }
  const installmentsTotal = Number.isInteger(input.installmentsTotal)
    ? Math.trunc(input.installmentsTotal)
    : 0
  if (installmentsTotal < 1 || installmentsTotal > 120) {
    return { ok: false, error: 'Las cuotas deben estar entre 1 y 120.' }
  }

  try {
    daysBetweenISO(input.purchaseDateISO, input.purchaseDateISO)
  } catch {
    return { ok: false, error: 'Ingresa una fecha de compra válida.' }
  }

  const firstDueDateISO = firstDueDateForPurchase(
    input.purchaseDateISO,
    debt.cutoffDay,
    debt.paymentDay,
  )
  const interestFree = installmentsTotal === 1 ? true : Boolean(input.interestFree)
  const plan: CardInstallmentPlan = {
    id: planId,
    title,
    category: input.category.trim() || 'Tarjeta',
    purchaseDateISO: input.purchaseDateISO,
    firstDueDateISO,
    principalAmount: amount,
    remainingPrincipal: amount,
    installmentsTotal,
    installmentsPaid: 0,
    ...(interestFree ? { interestFree: true } : {}),
    ...(input.annualRateEA !== undefined &&
    Number.isFinite(input.annualRateEA) &&
    input.annualRateEA >= 0
      ? { annualRateEA: input.annualRateEA }
      : {}),
  }

  const nextScheduleStart =
    debt.balance <= 0
      ? firstDueDateISO
      : debt.scheduleStartDateISO !== undefined && firstDueDateISO < debt.scheduleStartDateISO
        ? firstDueDateISO
        : (debt.scheduleStartDateISO ?? state.anchorDateISO)

  const nextState: FinancialState = {
    ...state,
    initialized: true,
    debts: state.debts.map((item) =>
      item.id !== debt.id
        ? item
        : {
            ...item,
            balance: Math.max(0, Math.round(item.balance)) + amount,
            active: true,
            scheduleStartDateISO: nextScheduleStart,
            installmentPlans: [...(item.installmentPlans ?? []), plan],
            ...(item.payments !== undefined
              ? { payments: blockPreviousDebtPaymentReversals(item) }
              : {}),
          },
    ),
  }

  const withLedger = appendLedgerEntry(nextState, {
    kind: 'card_purchase',
    effectiveDateISO: input.purchaseDateISO,
    recordedDateISO: todayISO,
    amount: -amount,
    pocketDeltas: {},
    cashAffected: false,
    title,
    category: plan.category,
    sourceId: debt.id,
    sourceRecordId: plan.id,
    cardDebtId: debt.id,
    installmentsTotal,
  })

  return { ok: true, state: withLedger, plan }
}

/**
 * Reverses a card purchase that has not yet had any installments paid.
 */
export function reverseCardPurchaseInState(
  state: FinancialState,
  debtId: string,
  planId: string,
  todayISO: string,
): { ok: true; state: FinancialState } | { ok: false; error: string } {
  const debt = state.debts.find((d) => d.id === debtId)
  const plan = debt?.installmentPlans?.find((p) => p.id === planId && !p.reversed)
  if (!debt || !plan) {
    return { ok: false, error: 'No se encontró la compra en esta tarjeta.' }
  }
  if (plan.installmentsPaid > 0 || plan.remainingPrincipal !== plan.principalAmount) {
    return {
      ok: false,
      error: 'Esta compra ya tiene cuotas pagadas. Ajusta el saldo manualmente.',
    }
  }

  const nextBalance = Math.max(0, Math.round(debt.balance) - Math.round(plan.remainingPrincipal))
  const nextState: FinancialState = {
    ...state,
    debts: state.debts.map((item) =>
      item.id !== debtId
        ? item
        : {
            ...item,
            balance: nextBalance,
            installmentPlans: item.installmentPlans?.map((entry) =>
              entry.id === planId ? { ...entry, remainingPrincipal: 0, reversed: true } : entry,
            ),
            ...(item.payments !== undefined
              ? { payments: blockPreviousDebtPaymentReversals(item) }
              : {}),
          },
    ),
  }

  const originalEntryId = findOpenCardPurchase(state, debtId, planId)
  return {
    ok: true,
    state: appendLedgerEntry(nextState, {
      kind: 'card_purchase_reversal',
      effectiveDateISO: todayISO,
      recordedDateISO: todayISO,
      amount: plan.principalAmount,
      pocketDeltas: {},
      cashAffected: false,
      title: `Reverso · ${plan.title}`,
      category: plan.category,
      sourceId: debtId,
      sourceRecordId: planId,
      cardDebtId: debtId,
      installmentsTotal: plan.installmentsTotal,
      ...(originalEntryId ? { reversesId: originalEntryId } : {}),
    }),
  }
}

export interface CardPurchaseImpactPreview {
  firstDueDateISO: string
  previousPayment: number
  newPayment: number
  paymentDelta: number
  projectedTotalOnDueDate: number
  projectedOperatingOnDueDate: number
  breachesFloor: boolean
}

/**
 * Pure preview used in `MovimientoFormSheet` to show how choosing 1 vs N
 * installments affects the next card billing payment and projected liquidity.
 */
export function previewCardPurchaseImpact(
  state: FinancialState,
  input: CardPurchaseInput,
  todayISO: string,
): CardPurchaseImpactPreview | null {
  const debt = state.debts.find((d) => d.id === input.debtId)
  if (debt?.kind !== 'credit_card') return null
  const applied = recordCardPurchaseInState(state, input, 'preview-plan', todayISO)
  if (!applied.ok) return null

  const firstDueDateISO = applied.plan.firstDueDateISO
  const prevSchedule = generateDebtSchedule(
    debt,
    debt.scheduleStartDateISO ?? state.anchorDateISO,
    24,
  )
  const nextDebt = applied.state.debts.find((d) => d.id === debt.id)!
  const nextSchedule = generateDebtSchedule(
    nextDebt,
    nextDebt.scheduleStartDateISO ?? applied.state.anchorDateISO,
    24,
  )

  const previousPayment = prevSchedule.rows.find((r) => r.dateISO === firstDueDateISO)?.payment ?? 0
  const newPayment = nextSchedule.rows.find((r) => r.dateISO === firstDueDateISO)?.payment ?? 0
  const horizonDays = Math.max(1, daysBetweenISO(todayISO, firstDueDateISO) + 1)
  const projected = projectCashFlow(applied.state, {
    startDateISO: todayISO,
    horizonDays,
    includeTimelineEvents: false,
  })
  const duePoint = projected.points[projected.points.length - 1]
  const projectedTotalOnDueDate = duePoint?.total ?? projected.projectedEndTotal
  const projectedOperatingOnDueDate =
    duePoint?.operatingBalance ?? getOperatingBalance(applied.state)

  return {
    firstDueDateISO,
    previousPayment,
    newPayment,
    paymentDelta: newPayment - previousPayment,
    projectedTotalOnDueDate,
    projectedOperatingOnDueDate,
    breachesFloor: projectedTotalOnDueDate < state.liquidityFloor,
  }
}
