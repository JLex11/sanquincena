import {
  generateDebtSchedule,
  hasOverdueDebtInstallment,
  openInstallment,
  outstandingPlanStep,
} from './amortization'
import {
  activeCardPlans,
  applyPrincipalToDebt,
  computeLegacyBaseBalance,
  debtMonthlyFees,
  debtScheduleTotal,
  planMonthlyRate,
  sumActivePlanPrincipal,
} from './cardBilling'
import { addDaysISO, daysBetweenISO } from './format'
import { appendLedgerEntry, findOpenDebtPayment, ledgerPrimaryPocketId } from './ledger'
import { applyPocketDeltas, OPERATING_POCKET_ID } from './pockets'
import type {
  AppliedPlanInstallment,
  CardInstallmentPlan,
  Debt,
  DebtPaymentRecord,
  DebtStatementOverride,
  ExtraPaymentRecord,
  FinancialState,
} from './types'

type Result = { ok: true; state: FinancialState } | { ok: false; error: string }

export type ExtraDebtPaymentResult =
  | { ok: true; state: FinancialState; record: ExtraPaymentRecord }
  | { ok: false; error: string }

/**
 * Applies an extra principal payment as one pure state transition: reduces the
 * debt, records the payment and appends the cash movement to the ledger. The
 * store, the income allocation and tests share this exact path.
 */
export function recordExtraDebtPaymentInState(
  state: FinancialState,
  debtId: string,
  amount: number,
  dateISO: string,
  recordId: string,
  affectsCash = true,
  context?: { pocketId: string; recordedDateISO: string },
): ExtraDebtPaymentResult {
  const pocketId = context?.pocketId ?? OPERATING_POCKET_ID
  if (context && !state.pockets.some((p) => p.id === pocketId && !p.archived))
    return { ok: false, error: 'El bolsillo ya no está disponible.' }
  const debt = state.debts.find((item) => item.id === debtId)
  if (!debt?.active || debt.balance <= 0) {
    return { ok: false, error: 'La deuda no está activa o ya está paga.' }
  }
  if (hasOverdueDebtInstallment(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, dateISO)) {
    return { ok: false, error: 'Primero pon al día la cuota atrasada de esta deuda.' }
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'El abono debe ser mayor a $0.' }
  }
  // Cap at the schedule obligation (plans + legacy), not the balance
  // field: if recorded plan principal exceeds the balance (legacy imported
  // data), a partial payment may leave the balance field unchanged while
  // the plans — the actual obligation — drop by the paid amount.
  const capped = Math.min(Math.round(amount), debtScheduleTotal(debt))
  if (capped <= 0) {
    return { ok: false, error: 'No queda saldo por abonar.' }
  }

  const record: ExtraPaymentRecord = {
    id: recordId,
    dateISO,
    amount: capped,
    deductFromOperating: affectsCash && pocketId === OPERATING_POCKET_ID,
  }
  const applied = applyPrincipalToDebt(debt, capped)
  const covered = sumActivePlanPrincipal(debt) - sumActivePlanPrincipal(applied)
  const nextDebts = state.debts.map((item) => {
    if (item.id !== debtId) return item
    // A card backed by installment plans must receive the payment on the
    // plans themselves: lowering only the balance would leave every plan
    // quota untouched and resurrect the paid amount on the next schedule.
    return {
      ...applied,
      extraPayments: [...item.extraPayments, record],
      ...(item.payments !== undefined ? { payments: blockPreviousDebtPaymentReversals(item) } : {}),
    }
  })
  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: affectsCash
      ? applyPocketDeltas(state.pockets, { [pocketId]: -capped })
      : state.pockets,
    debts: nextDebts,
  }
  const withLedger = appendLedgerEntry(next, {
    kind: 'debt_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: context?.recordedDateISO ?? dateISO,
    amount: -capped,
    pocketDeltas: affectsCash ? { [pocketId]: -capped } : {},
    cashAffected: affectsCash,
    title: `Abono extra · ${debt.name}`,
    category: 'Deudas',
    sourceId: debtId,
    sourceRecordId: record.id,
    principal: capped,
    ...(covered > 0 ? { coveredPurchasePrincipal: covered } : {}),
  })
  return { ok: true, state: withLedger, record }
}

export function blockPreviousDebtPaymentReversals(debt: Debt): Debt['payments'] {
  return debt.payments?.map((payment) =>
    payment.reversed ? payment : { ...payment, reversalBlocked: true },
  )
}

export function setDebtStatementOverrideInState(
  state: FinancialState,
  debtId: string,
  override: DebtStatementOverride | undefined,
): Result {
  const debt = state.debts.find((item) => item.id === debtId)
  if (debt?.kind !== 'credit_card') {
    return { ok: false, error: 'Solo puedes ajustar el extracto de una tarjeta de crédito.' }
  }
  if (override !== undefined) {
    try {
      daysBetweenISO(override.dueDateISO, override.dueDateISO)
    } catch {
      return { ok: false, error: 'Fecha de vencimiento inválida.' }
    }
    if (!Number.isFinite(override.amount) || override.amount < 0) {
      return { ok: false, error: 'El valor del extracto debe ser $0 o mayor.' }
    }
  }
  const normalized =
    override !== undefined
      ? { dueDateISO: override.dueDateISO, amount: Math.round(override.amount) }
      : undefined
  return {
    ok: true,
    state: {
      ...state,
      debts: state.debts.map((item) => {
        if (item.id !== debtId) return item
        const next: Debt = { ...item }
        if (normalized !== undefined) {
          next.currentStatementOverride = normalized
        } else {
          delete next.currentStatementOverride
        }
        return next
      }),
    },
  }
}

export function recordDebtInstallment(
  state: FinancialState,
  debtId: string,
  todayISO: string,
  id: string,
  expectedDueDateISO?: string,
  deductFromOperating = true,
  customAmount?: number,
  bank?: {
    pocketId: string
    paidDateISO: string
    groupId?: string
    revision?: number
    reconciled?: boolean
  },
): Result {
  const pocketId = bank?.pocketId ?? OPERATING_POCKET_ID
  const paidDateISO = bank?.paidDateISO ?? todayISO
  if (bank && !state.pockets.some((p) => p.id === pocketId && !p.archived))
    return { ok: false, error: 'El bolsillo ya no está disponible.' }
  const debt = state.debts.find((item) => item.id === debtId)
  if (!debt) return { ok: false, error: 'La deuda no tiene una cuota pendiente.' }
  if (!debt.active || debt.balance <= 0)
    return { ok: false, error: 'La deuda no tiene una cuota pendiente.' }
  const row = generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, 1)
    .rows[0]
  if (!row) return { ok: false, error: 'La deuda no tiene una cuota pendiente.' }
  if (expectedDueDateISO && row.dateISO !== expectedDueDateISO)
    return { ok: false, error: 'Primero debes registrar la cuota anterior pendiente.' }

  const open = openInstallment(debt)
  const pending = open?.dueDateISO === row.dateISO ? open : undefined
  const rowFees = pending ? (pending.fees ?? 0) : debtMonthlyFees(debt)
  const effectivePayment =
    customAmount !== undefined && Number.isFinite(customAmount)
      ? Math.min(
          Math.max(0, Math.round(customAmount)),
          row.startingBalance + row.interest + rowFees,
        )
      : row.payment
  if (effectivePayment <= 0) return { ok: false, error: 'La cuota debe ser mayor a cero.' }

  const partial = effectivePayment < row.payment
  const effectiveFees = Math.min(rowFees, effectivePayment)
  const afterFees = effectivePayment - effectiveFees
  const effectiveInterest = partial ? Math.min(row.interest, afterFees) : row.interest
  const effectivePrincipal = afterFees - effectiveInterest
  const remainingDebtPayment = Math.max(
    0,
    row.payment - rowFees - (effectiveInterest + effectivePrincipal),
  )
  const remainingFees = Math.max(0, rowFees - effectiveFees)
  const remainingInstallment = partial
    ? {
        payment: remainingDebtPayment,
        interest: Math.max(0, row.interest - effectiveInterest),
        ...(remainingFees > 0 ? { fees: remainingFees } : {}),
      }
    : undefined
  const effectiveEndingBalance = Math.max(0, row.startingBalance - effectivePrincipal)

  let nextPlans: CardInstallmentPlan[] | undefined = debt.installmentPlans
  let appliedPlanInstallments: AppliedPlanInstallment[] | undefined
  let coveredPurchasePrincipal = 0

  if (debt.kind === 'credit_card' && activeCardPlans(debt).length > 0 && effectivePrincipal > 0) {
    const planMap = new Map<string, CardInstallmentPlan>(
      (debt.installmentPlans ?? []).map((plan) => [plan.id, { ...plan }]),
    )
    const appliedMap = new Map<string, AppliedPlanInstallment>()
    let remainingToApply = effectivePrincipal

    const duePlans = activeCardPlans(debt).filter((p) => p.firstDueDateISO <= row.dateISO)
    for (const plan of duePlans) {
      if (remainingToApply <= 0) break
      const mutable = planMap.get(plan.id)!
      const remainingInstallments = Math.max(
        1,
        mutable.installmentsTotal - mutable.installmentsPaid,
      )
      const step = outstandingPlanStep(
        debt,
        open?.dueDateISO === row.dateISO ? row.dateISO : undefined,
        plan.id,
        mutable.remainingPrincipal,
        remainingInstallments,
        planMonthlyRate(mutable, debt.annualRateEA),
      )
      const appliedPrincipal = Math.min(
        remainingToApply,
        step.principal,
        mutable.remainingPrincipal,
      )
      mutable.remainingPrincipal = Math.max(0, mutable.remainingPrincipal - appliedPrincipal)
      if (appliedPrincipal > 0) {
        const previousInstallmentsPaid = mutable.installmentsPaid
        const installmentNumber = Math.min(mutable.installmentsTotal, mutable.installmentsPaid + 1)
        if (!partial || appliedPrincipal === step.principal)
          mutable.installmentsPaid = installmentNumber
        coveredPurchasePrincipal += appliedPrincipal
        appliedMap.set(plan.id, {
          planId: plan.id,
          principal: appliedPrincipal,
          interest: step.interest,
          installmentNumber,
          previousInstallmentsPaid,
        })
      }
      remainingToApply -= appliedPrincipal
    }

    // Apply surplus to legacy base balance first, then extra principal to remaining plans.
    const baseBalance = computeLegacyBaseBalance(debt)
    if (remainingToApply > 0 && baseBalance > 0) {
      remainingToApply -= Math.min(remainingToApply, baseBalance)
    }

    if (remainingToApply > 0) {
      for (const plan of activeCardPlans(debt)) {
        if (remainingToApply <= 0) break
        const mutable = planMap.get(plan.id)!
        if (mutable.remainingPrincipal <= 0) continue
        const previousInstallmentsPaid = mutable.installmentsPaid
        const extra = Math.min(remainingToApply, mutable.remainingPrincipal)
        mutable.remainingPrincipal = Math.max(0, mutable.remainingPrincipal - extra)
        if (mutable.remainingPrincipal === 0) {
          mutable.installmentsPaid = mutable.installmentsTotal
        }
        coveredPurchasePrincipal += extra
        const existingApp = appliedMap.get(plan.id)
        if (existingApp) {
          existingApp.extraPrincipal = (existingApp.extraPrincipal ?? 0) + extra
          if (existingApp.previousInstallmentsPaid === undefined) {
            existingApp.previousInstallmentsPaid = previousInstallmentsPaid
          }
        } else {
          appliedMap.set(plan.id, {
            planId: plan.id,
            principal: 0,
            interest: 0,
            installmentNumber: Math.max(1, mutable.installmentsPaid),
            extraPrincipal: extra,
            previousInstallmentsPaid,
          })
        }
        remainingToApply -= extra
      }
    }

    nextPlans = (debt.installmentPlans ?? []).map((orig) => planMap.get(orig.id) ?? orig)
    if (appliedMap.size > 0) {
      appliedPlanInstallments = [...appliedMap.values()]
    }
  }

  const clearedStatementOverride =
    !partial && debt.currentStatementOverride?.dueDateISO === row.dateISO
      ? debt.currentStatementOverride
      : undefined

  const record: DebtPaymentRecord = {
    id,
    paidDateISO,
    dueDateISO: row.dateISO,
    payment: effectivePayment,
    interest: effectiveInterest,
    principal: effectivePrincipal,
    startingBalance: row.startingBalance,
    endingBalance: effectiveEndingBalance,
    cashDebited: deductFromOperating && !bank?.reconciled,
    ...(remainingInstallment ? { remainingInstallment } : {}),
    ...(bank?.groupId ? { bankGroupId: bank.groupId } : {}),
    ...(bank?.revision ? { bankRevision: bank.revision } : {}),
    ...(coveredPurchasePrincipal > 0 ? { coveredPurchasePrincipal } : {}),
    ...(appliedPlanInstallments ? { appliedPlanInstallments } : {}),
    ...(clearedStatementOverride ? { clearedStatementOverride } : {}),
  }

  const next: FinancialState = {
    ...state,
    pockets: deductFromOperating
      ? applyPocketDeltas(state.pockets, { [pocketId]: -effectivePayment })
      : state.pockets,
    debts: state.debts.map((item) => {
      if (item.id !== debtId) return item
      const updated: Debt = {
        ...item,
        balance: effectiveEndingBalance,
        scheduleStartDateISO: partial ? row.dateISO : addDaysISO(row.dateISO, 1),
        payments: [...(item.payments ?? []), record],
        ...(nextPlans !== undefined ? { installmentPlans: nextPlans } : {}),
      }
      if (clearedStatementOverride) {
        delete updated.currentStatementOverride
      }
      return updated
    }),
  }
  return {
    ok: true,
    state: appendLedgerEntry(next, {
      kind: 'debt_payment',
      effectiveDateISO: paidDateISO,
      recordedDateISO: todayISO,
      amount: -effectivePayment,
      pocketDeltas: deductFromOperating ? { [pocketId]: -effectivePayment } : {},
      cashAffected: deductFromOperating,
      title: partial ? `Abono · ${debt.name}` : `Cuota ${debt.name}`,
      category: 'Deudas',
      sourceId: debtId,
      sourceRecordId: id,
      interest: effectiveInterest,
      principal: effectivePrincipal,
      ...(coveredPurchasePrincipal > 0 ? { coveredPurchasePrincipal } : {}),
    }),
  }
}

export function reverseDebtInstallment(
  state: FinancialState,
  debtId: string,
  todayISO?: string,
  expectedPaymentId?: string,
  expectedGroupId?: string,
  correcting = false,
): Result {
  const debt = state.debts.find((item) => item.id === debtId)
  const payment = debt?.payments
    ?.slice()
    .reverse()
    .find((item) => !item.reversed)
  if (!debt || !payment) return { ok: false, error: 'No hay un pago de cuota para revertir.' }
  if (payment.bankGroupId !== expectedGroupId)
    return { ok: false, error: 'Deshaz la transferencia completa desde el Buzón.' }
  if (expectedPaymentId !== undefined && payment.id !== expectedPaymentId)
    return { ok: false, error: 'Hay un pago más reciente. Revisa el historial en Deudas.' }
  if (payment.reversalBlocked)
    return { ok: false, error: 'La deuda cambió después del pago. Ajusta la deuda manualmente.' }
  if (debt.balance !== payment.endingBalance)
    return { ok: false, error: 'El saldo cambió después del pago. Ajusta la deuda manualmente.' }

  const restoredPlans =
    debt.installmentPlans && payment.appliedPlanInstallments?.length
      ? debt.installmentPlans.map((plan) => {
          const applied = payment.appliedPlanInstallments?.find((a) => a.planId === plan.id)
          if (!applied) return plan
          const restoredPrincipal =
            plan.remainingPrincipal + applied.principal + (applied.extraPrincipal ?? 0)
          const restoredPaid =
            applied.previousInstallmentsPaid !== undefined
              ? applied.previousInstallmentsPaid
              : applied.principal > 0
                ? Math.max(0, applied.installmentNumber - 1)
                : Math.min(plan.installmentsPaid, Math.max(0, plan.installmentsTotal - 1))
          return {
            ...plan,
            remainingPrincipal: Math.min(plan.principalAmount, restoredPrincipal),
            installmentsPaid: restoredPaid,
          }
        })
      : debt.installmentPlans

  const reversalDate = todayISO ?? payment.paidDateISO
  const original = findOpenDebtPayment(state, debtId, payment.id)
  // A correction cancels the original allocation in its own period. Reconciliation
  // only changes whether a later undo may still return cash to the pocket.
  const cancelCash = correcting ? !!original?.cashAffected : payment.cashDebited
  const pocketId = (original && ledgerPrimaryPocketId(original)) ?? OPERATING_POCKET_ID
  if (payment.cashDebited && !state.pockets.some((p) => p.id === pocketId && !p.archived))
    return { ok: false, error: 'El bolsillo del pago ya no está disponible.' }
  const next: FinancialState = {
    ...state,
    pockets: payment.cashDebited
      ? applyPocketDeltas(state.pockets, { [pocketId]: payment.payment })
      : state.pockets,
    debts: state.debts.map((item) =>
      item.id === debtId
        ? {
            ...item,
            balance: payment.startingBalance,
            scheduleStartDateISO: payment.dueDateISO,
            ...(restoredPlans !== undefined ? { installmentPlans: restoredPlans } : {}),
            ...(payment.clearedStatementOverride
              ? { currentStatementOverride: payment.clearedStatementOverride }
              : {}),
            payments: item.payments?.map((entry) =>
              entry.id === payment.id ? { ...entry, reversed: true } : entry,
            ),
          }
        : item,
    ),
  }
  return {
    ok: true,
    state: appendLedgerEntry(next, {
      kind: 'debt_payment_reversal',
      effectiveDateISO: correcting ? payment.paidDateISO : reversalDate,
      recordedDateISO: reversalDate,
      amount: payment.payment,
      pocketDeltas: cancelCash ? { [pocketId]: payment.payment } : {},
      cashAffected: cancelCash,
      title: `Reverso cuota ${debt.name}`,
      category: 'Deudas',
      sourceId: debtId,
      sourceRecordId: payment.id,
      ...(payment.coveredPurchasePrincipal
        ? { coveredPurchasePrincipal: payment.coveredPurchasePrincipal }
        : {}),
      ...(original ? { reversesId: original.id } : {}),
    }),
  }
}
