import { buildClosingSummary } from '../../closing'
import { buildCommitments, type Commitment, committedOutflows } from '../../commitments'
import { buildDebtPlan } from '../../debtPlan'
import { daysBetweenISO, formatCOP, formatSpanishDate } from '../../format'
import { type ResolvedPayCycle, resolvePayCycle } from '../../payCycle'
import {
  computeSafeToSpend,
  dailyAllowance as dailyAmount,
  type SafeToSpendResult,
} from '../../safeToSpend'
import type { FinancialState, ProjectionResult } from '../../types'
import { buildQueryLedger } from './ledger'
import type { ChatAnswer, QuerySpec, WhatIfMode } from './types'

/**
 * Copilot answers composed from the existing domain modules (safe-to-spend,
 * pay cycle, commitments, closing and the debt plan). Everything here is
 * local and read-only: a briefing only reads the current cycle, and a
 * what-if simulates in memory without registering any movement.
 */

function finiteOrZero(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function roundCop(value: number): number {
  return Math.round(finiteOrZero(value))
}

interface CycleContext {
  cycle: ResolvedPayCycle
  commitments: Commitment[]
  safe: SafeToSpendResult
  events: readonly ProjectionResult['timelineEvents'][number][]
}

/** The one safe-to-spend computation shared by briefing and what-if. */
function cycleContext(
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  payCycleDays?: readonly number[],
): CycleContext {
  const cycle = resolvePayCycle(state, payCycleDays, todayISO)
  const events = projection.timelineEvents ?? []
  const commitments = buildCommitments(events, todayISO)
  const safe = computeSafeToSpend({
    state,
    events,
    goals: state.goals ?? [],
    cycle,
    todayISO,
    commitments,
  })
  return { cycle, commitments, safe, events }
}

export function dailyAllowance(safe: SafeToSpendResult, simulated?: number) {
  const days = safe.daysUntilNextPayday
  if (safe.source === 'estimated' || days <= 1 || (simulated ?? safe.available) <= 0)
    return undefined
  return {
    label: 'Por día',
    amount: simulated === undefined ? safe.perDay : dailyAmount(simulated, days),
    caption: `Faltan ${days} días al próximo pago`,
  }
}

export function availabilityPeriod(safe: SafeToSpendResult) {
  if (safe.source === 'estimated')
    return safe.daysUntilNextPayday <= 1
      ? 'Estimación para hoy'
      : `Estimación para ${safe.daysUntilNextPayday} días`
  if (safe.daysUntilNextPayday <= 1) return 'Para hoy'
  return `Hasta el ${formatSpanishDate(safe.nextPaydayISO, 'short')}`
}

/** Pending outflows that land on or before the next payday (the cutoff). */
function pendingBeforeCutoff(
  state: FinancialState,
  ctx: CycleContext,
  todayISO: string,
): Commitment[] {
  const goalPocketIds = new Set(
    (state.goals ?? []).filter((goal) => goal.status === 'active').map((goal) => goal.pocketId),
  )
  return committedOutflows(ctx.commitments, {
    todayISO,
    untilISO: ctx.cycle.nextPaydayISO,
    excludedPocketIds: goalPocketIds,
  })
}

/**
 * «Cómo voy esta quincena»: available money from computeSafeToSpend, the
 * per-day pace until the next payday, pending commitments before the cutoff
 * and the closing note of the previous cycle when there is one.
 */
export function buildBriefingAnswer(
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  payCycleDays?: readonly number[],
): ChatAnswer {
  const ctx = cycleContext(state, todayISO, projection, payCycleDays)
  const pending = pendingBeforeCutoff(state, ctx, todayISO)
  const pendingTotal = pending.reduce((sum, item) => sum + finiteOrZero(item.amount), 0)
  const start = ctx.cycle.previousPaydayISO
  const paid = buildQueryLedger(state, start, todayISO, 'paid', todayISO)
  const spent = roundCop(
    paid.entries.reduce((total, entry) => {
      const expense = entry.isReversal ? entry.kind === 'income' : entry.kind === 'expense'
      return expense ? total - entry.signedAmount : total
    }, 0),
  )
  // Estimate a uniform daily pace from free funds, excluding earmarked commitments.
  const elapsed = Math.max(1, daysBetweenISO(start, todayISO) + 1)
  const cycleDays = Math.max(elapsed, daysBetweenISO(start, ctx.cycle.nextPaydayISO))
  const expected = roundCop((Math.max(0, spent + ctx.safe.available) * elapsed) / cycleDays)

  let closingNote: string | undefined
  try {
    closingNote = buildClosingSummary(state, ctx.cycle, ctx.events, todayISO, ctx.commitments)
      ?.notes[0]
  } catch {
    closingNote = undefined
  }

  const statusWord =
    ctx.safe.status === 'ok' ? 'Vas bien' : ctx.safe.status === 'tight' ? 'Vas justo' : 'Vas corto'
  const captionParts = [
    `${statusWord} esta quincena.`,
    pending.length > 0
      ? `Tienes ${pending.length} compromiso${pending.length === 1 ? '' : 's'} pendiente${pending.length === 1 ? '' : 's'} por ${formatCOP(roundCop(pendingTotal))} antes del corte.`
      : 'Sin compromisos pendientes antes del corte.',
    closingNote,
  ].filter((part): part is string => typeof part === 'string' && part.length > 0)

  return {
    kind: 'metric',
    title: 'Cómo vas esta quincena',
    overline: 'Resumen de quincena',
    amount: roundCop(ctx.safe.available),
    detail: {
      kind: 'briefing',
      spent,
      expected,
      pendingCount: pending.length,
      pendingTotal: roundCop(pendingTotal),
      status: statusWord,
      ...(closingNote ? { closingNote } : {}),
    },
    caption: captionParts.join(' '),
    secondary: dailyAllowance(ctx.safe),
    filter: {},
  }
}

function whatIfModeOf(spec: QuerySpec): WhatIfMode {
  const mode = spec.whatIfMode ?? spec.hypotheticalMode
  if (mode === 'debt_payment' || mode === 'income' || mode === 'expense') return mode
  return spec.movementKind === 'income' ? 'income' : 'expense'
}

function matchesDebtName(name: string, needle: string | undefined): boolean {
  if (needle === undefined || needle.trim() === '') return false
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
  const haystack = normalize(name)
  const target = normalize(needle)
  return haystack.includes(target) || target.includes(haystack)
}

/**
 * «Y si pago 300k a la tarjeta»: simulates the payment in memory. Debt
 * phrasing runs the avalanche plan (months and interest saved); anything
 * else just subtracts (or adds) the amount from the safe-to-spend figure.
 * A what-if answer is a metric card with no confirmable candidates behind it.
 */
export function buildWhatIfAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  payCycleDays?: readonly number[],
): ChatAnswer {
  const rawAmount = spec.whatIfAmount ?? spec.hypotheticalAmount
  const ctx = cycleContext(state, todayISO, projection, payCycleDays)
  const mode = whatIfModeOf(spec)

  if (rawAmount === undefined || !Number.isFinite(rawAmount) || rawAmount <= 0) {
    return {
      kind: 'clarify',
      title: 'Simulación sin monto',
      body: 'Dime el monto hipotético, por ejemplo: si gasto 200 mil en comida, ¿cuánto me queda libre?',
      suggestions: [],
    }
  }
  const amount = Math.round(rawAmount)

  if (mode === 'debt_payment') {
    const activeDebts = state.debts.filter((debt) => debt.active && debt.balance > 0)
    if (activeDebts.length > 0) {
      // A debt the user named ("si pago 300k a la tarjeta") gets a plan
      // restricted to that debt alone, so its months/interest saved are
      // never borrowed from the global avalanche target. Without a named
      // debt, the global plan names whichever debt it accelerates.
      const namedTarget =
        activeDebts.find((debt) => matchesDebtName(debt.name, spec.debtName)) ??
        activeDebts.find((debt) => matchesDebtName(debt.name, spec.category))
      const plan = buildDebtPlan(namedTarget !== undefined ? [namedTarget] : state.debts, {
        strategy: 'avalanche',
        extraMonthly: amount,
        todayISO,
      })
      const target =
        namedTarget ?? activeDebts.find((debt) => debt.id === plan.targetDebtId) ?? activeDebts[0]!
      const remaining = roundCop(ctx.safe.available) - amount
      const monthsText =
        plan.months !== null
          ? `terminarías en ${plan.months} meses`
          : 'con ese pago no terminarías de pagarla'
      const monthsSaved =
        plan.monthsSaved !== null && plan.monthsSaved > 0
          ? ` (${plan.monthsSaved} meses menos)`
          : ''
      const interestSaved = roundCop(Math.max(0, plan.interestSaved))
      const caption =
        `Si pagas ${formatCOP(amount)} extra a ${target.name}, ${monthsText}${monthsSaved}` +
        (interestSaved > 0 ? ` y ahorrarías ${formatCOP(interestSaved)} en intereses` : '') +
        `.` +
        ` Te quedarían ${formatCOP(remaining)} libres.`
      return {
        kind: 'metric',
        title: 'Si pagas eso a tu deuda',
        overline: 'Simulación',
        amount: remaining,
        detail: {
          kind: 'simulation',
          scenario: `Si pagas ${formatCOP(amount)} extra a ${target.name}`,
          explanation: `Disponible después del pago${monthsSaved}.`,
        },
        caption,
        secondary: {
          label: 'Interés ahorrado',
          amount: interestSaved,
          caption: monthsText,
        },
        filter: {},
      }
    }
    // No active debt to pay down: fall through to the plain subtraction.
  }

  const signed = mode === 'income' ? amount : -amount
  const remaining = roundCop(ctx.safe.available) + signed
  const categorySuffix =
    mode === 'expense' && spec.category ? ` en ${spec.category.toLowerCase()}` : ''
  let caption: string
  if (mode === 'income') {
    caption = `Si recibes ${formatCOP(amount)}, te quedarían ${formatCOP(remaining)} libres.`
  } else if (remaining >= 0) {
    caption = `Si gastas ${formatCOP(amount)}${categorySuffix}, te quedarían ${formatCOP(remaining)} libres.`
  } else {
    caption =
      `Si gastas ${formatCOP(amount)}${categorySuffix}, no te alcanza: ` +
      `te faltarían ${formatCOP(-remaining)} y te quedarían ${formatCOP(remaining)} libres.`
  }

  return {
    kind: 'metric',
    title: mode === 'income' ? 'Si recibes eso' : 'Si gastas eso',
    overline: 'Simulación',
    amount: remaining,
    detail: {
      kind: 'simulation',
      scenario: `Si ${mode === 'income' ? 'recibes' : 'gastas'} ${formatCOP(amount)}${categorySuffix}`,
      explanation:
        remaining < 0
          ? `Te faltarían ${formatCOP(-remaining)} para cubrir tus compromisos.`
          : `${availabilityPeriod(ctx.safe)}.`,
    },
    caption,
    secondary: dailyAllowance(ctx.safe, remaining),
    filter: {},
  }
}
