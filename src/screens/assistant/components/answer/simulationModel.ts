import type { SimulationParams, WhatIfMode } from '../../../../domain/chat/query/types'
import { buildDebtPlan } from '../../../../domain/debtPlan'
import { formatCOP, todayISODate } from '../../../../domain/format'
import { dailyAllowance as dailyAmount } from '../../../../domain/safeToSpend'
import type { Debt } from '../../../../domain/types'

export interface SimulationDebtImpact {
  months: number | null
  monthsSaved: number | null
  interestSaved: number
  payoffDateISO: string | null
}

export interface ComputedSimulationResult {
  scenarioTitle: string
  remaining: number
  signedDelta: number
  explanation: string
  dailyPerDay: number | null
  tone: 'positive' | 'negative'
  debtImpact?: SimulationDebtImpact
}

function roundPreset(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0
  if (amount >= 1_000_000) return Math.round(amount / 50_000) * 50_000
  if (amount >= 100_000) return Math.round(amount / 10_000) * 10_000
  return Math.max(5_000, Math.round(amount / 5_000) * 5_000)
}

/** Suggested slider ceiling derived from the baseline scenario and available money. */
export function suggestedSimulationMax(params: SimulationParams): number {
  const base = Number.isFinite(params.initialAmount) ? Math.max(0, params.initialAmount) : 0
  const available = Number.isFinite(params.availableBefore)
    ? Math.max(0, params.availableBefore)
    : 0
  return Math.max(200_000, Math.round(base * 2), Math.round(available * 1.25))
}

/** Three readable quick-tap preset amounts centered around the initial simulated value. */
export function simulationPresetAmounts(params: SimulationParams): number[] {
  const initial = Math.max(0, Math.round(params.initialAmount))
  if (initial <= 0) return [50_000, 100_000, 200_000]
  const low = roundPreset(initial * 0.5)
  const high = roundPreset(initial * 2)
  const set = new Set<number>()
  if (low > 0 && low !== initial) set.add(low)
  set.add(initial)
  if (high > 0 && high !== initial) set.add(high)
  return [...set].sort((a, b) => a - b)
}

/** Recomputes a what-if simulation card purely in memory without modifying store state. */
export function computeWhatIfResult(
  params: SimulationParams,
  amountInput: number,
  mode: WhatIfMode,
  debts?: readonly Debt[],
  todayISO?: string,
): ComputedSimulationResult {
  const amount = Number.isFinite(amountInput) && amountInput > 0 ? Math.round(amountInput) : 0
  const availableBefore = Number.isFinite(params.availableBefore)
    ? Math.round(params.availableBefore)
    : 0
  const signedDelta = mode === 'income' ? amount : -amount
  const remaining = availableBefore + signedDelta
  const tone = remaining < 0 ? 'negative' : 'positive'

  if (mode === 'debt_payment') {
    const targetName = params.debtName ?? 'tu deuda'
    let debtImpact: SimulationDebtImpact | undefined
    let monthsSavedSuffix = ''

    if (debts && debts.length > 0 && amount > 0) {
      const activeDebts = debts.filter((debt) => debt.active && debt.balance > 0)
      const scopedDebt =
        params.scopedToDebt && params.debtId
          ? activeDebts.find((debt) => debt.id === params.debtId)
          : undefined
      const planDebts = params.scopedToDebt ? (scopedDebt ? [scopedDebt] : []) : activeDebts
      if (planDebts.length > 0) {
        const plan = buildDebtPlan(planDebts, {
          strategy: 'avalanche',
          extraMonthly: amount,
          todayISO: todayISO ?? todayISODate(),
        })
        debtImpact = {
          months: plan.months,
          monthsSaved: plan.monthsSaved,
          interestSaved:
            plan.stuckDebtIds.length === 0 ? Math.round(Math.max(0, plan.interestSaved)) : 0,
          payoffDateISO: plan.debtFreeDateISO,
        }
        if (plan.monthsSaved !== null && plan.monthsSaved > 0) {
          monthsSavedSuffix = ` (${plan.monthsSaved === 1 ? '1 mes menos' : `${plan.monthsSaved} meses menos`})`
        }
      }
    }

    const explanation =
      remaining < 0
        ? `Te faltarían ${formatCOP(-remaining)} después del pago.`
        : amount === 0
          ? 'Mueve el deslizador para simular un abono extra.'
          : `Disponible después del pago${monthsSavedSuffix}.`

    return {
      scenarioTitle: `Si pagas ${formatCOP(amount)} extra a ${targetName}`,
      remaining,
      signedDelta,
      explanation,
      dailyPerDay: null,
      tone,
      ...(debtImpact ? { debtImpact } : {}),
    }
  }

  const categorySuffix =
    mode === 'expense' && params.category ? ` en ${params.category.toLowerCase()}` : ''
  const scenarioTitle = `Si ${mode === 'income' ? 'recibes' : 'gastas'} ${formatCOP(amount)}${categorySuffix}`
  const days = params.daysUntilNextPayday ?? 0
  const dailyPerDay =
    !params.estimatedCycle && days > 1 && remaining > 0 ? dailyAmount(remaining, days) : null
  const periodText = params.periodLabel ? `${params.periodLabel}.` : 'Disponible estimado.'
  const explanation =
    remaining < 0
      ? `Te faltarían ${formatCOP(-remaining)} para cubrir tus compromisos.`
      : periodText

  return {
    scenarioTitle,
    remaining,
    signedDelta,
    explanation,
    dailyPerDay,
    tone,
  }
}

export function simulationMonthsLabel(impact: SimulationDebtImpact): string {
  if (impact.monthsSaved !== null && impact.monthsSaved > 0) {
    return impact.monthsSaved === 1 ? '1 mes menos' : `${impact.monthsSaved} meses menos`
  }
  if (impact.months !== null) {
    return impact.months === 1 ? '1 mes' : `${impact.months} meses`
  }
  return 'No estimable'
}
