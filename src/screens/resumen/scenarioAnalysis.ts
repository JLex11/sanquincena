import { estimateMonthlyPayment } from '../../domain/amortization'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type {
  FinancialState,
  FloorBreachAlert,
  ProjectionResult,
  SimulationPatch,
} from '../../domain/types'
import { monthlyRecurringTotals } from './scenarios'

export type ScenarioVerdict = 'safe' | 'tight' | 'dip' | 'negative' | 'improves' | 'neutral'

export interface ScenarioMetric {
  key: string
  label: string
  base: string
  scenario: string
  delta: string
  tone: 'positive' | 'negative' | 'neutral'
}

export interface ScenarioCause {
  title: string
  amount: number
  count: number
}

export interface ScenarioDebtDelta {
  debtId: string
  name: string
  baseInterest: number
  scenarioInterest: number
  basePayoffDateISO: string | null
  scenarioPayoffDateISO: string | null
}

export interface ScenarioInsight {
  verdict: ScenarioVerdict
  headline: string
  detail: string
  margin: {
    base: number
    scenario: number
    delta: number
    scenarioDateISO: string | null
  }
  firstBreach: {
    base: FloorBreachAlert | null
    scenario: FloorBreachAlert | null
  }
  worstBreach: {
    base: FloorBreachAlert | null
    scenario: FloorBreachAlert | null
  }
  breachDays: { base: number; scenario: number }
  endDelta: number
  interestDelta: number
  debts: ScenarioDebtDelta[]
  debtInterestDelta: number
  sustainability: {
    monthlySurplus: number
    monthlyCost: number
    over: number
  } | null
  causes: ScenarioCause[]
  metrics: ScenarioMetric[]
}

export interface BuildScenarioInsightInput {
  state: FinancialState
  base: ProjectionResult
  scenario: ProjectionResult
  patch: SimulationPatch
  todayISO: string
  horizonDays: number
}

function worstBreach(result: ProjectionResult): FloorBreachAlert | null {
  let worst: FloorBreachAlert | null = null
  for (const breach of result.floorBreaches) {
    if (worst === null || breach.projectedTotal < worst.projectedTotal) worst = breach
  }
  return worst
}

function signedMoney(value: number): string {
  if (value === 0) return formatCOP(0)
  return formatCOP(value, { signed: true, compact: true })
}

function daysTone(baseValue: number, scenarioValue: number): 'positive' | 'negative' | 'neutral' {
  if (scenarioValue === baseValue) return 'neutral'
  return scenarioValue < baseValue ? 'positive' : 'negative'
}

function moneyTone(delta: number): 'positive' | 'negative' | 'neutral' {
  if (delta === 0) return 'neutral'
  return delta > 0 ? 'positive' : 'negative'
}

function signedCount(value: number): string {
  if (value === 0) return '0'
  return value > 0 ? `+${value}` : String(value)
}

/**
 * Turns the floor into the headline. The ending balance is deliberately not
 * the main verdict: a scenario can end higher and still dip below the floor.
 */
export function buildScenarioInsight(input: BuildScenarioInsightInput): ScenarioInsight {
  const { state, base, scenario, patch, todayISO } = input
  const floor =
    Number.isFinite(state.liquidityFloor) && state.liquidityFloor > 0 ? state.liquidityFloor : 0
  const baseFirst = base.floorBreaches[0] ?? null
  const scenarioFirst = scenario.floorBreaches[0] ?? null
  const baseWorst = worstBreach(base)
  const scenarioWorst = worstBreach(scenario)
  const baseMargin = (base.lowestPoint?.total ?? 0) - floor
  const scenarioMargin = (scenario.lowestPoint?.total ?? 0) - floor
  const baseNegative = base.lowestPoint !== null && base.lowestPoint.total < 0
  const scenarioNegative = scenario.lowestPoint !== null && scenario.lowestPoint.total < 0
  const baseBreachDays = base.floorBreaches.length
  const scenarioBreachDays = scenario.floorBreaches.length

  let verdict: ScenarioVerdict = 'neutral'
  if (scenario.error !== undefined || base.error !== undefined) {
    verdict = 'neutral'
  } else if (scenarioNegative && !baseNegative) {
    verdict = 'negative'
  } else if (scenarioNegative && baseNegative) {
    verdict =
      (scenarioWorst?.deficit ?? Infinity) < (baseWorst?.deficit ?? Infinity)
        ? 'improves'
        : 'negative'
  } else if (scenarioFirst !== null && baseFirst === null) {
    verdict = 'dip'
  } else if (scenarioFirst !== null && baseFirst !== null) {
    if (
      scenarioFirst.dateISO > baseFirst.dateISO ||
      (scenarioWorst?.deficit ?? Infinity) < (baseWorst?.deficit ?? Infinity)
    ) {
      verdict = 'improves'
    } else if (
      scenarioFirst.dateISO === baseFirst.dateISO &&
      scenarioWorst?.deficit === baseWorst?.deficit
    ) {
      verdict = 'neutral'
    } else {
      verdict = 'dip'
    }
  } else if (scenarioFirst === null && baseFirst !== null) {
    verdict = 'improves'
  } else {
    verdict = scenarioMargin === 0 ? 'tight' : 'safe'
  }

  const worstDateISO = scenarioWorst?.dateISO ?? scenario.lowestPoint?.dateISO ?? null
  const adverseEvents = scenario.timelineEvents.filter(
    (event) =>
      event.amount < 0 &&
      !event.paid &&
      !event.skipped &&
      event.source !== 'transfer' &&
      event.source !== 'yield' &&
      event.source !== 'card_purchase' &&
      (worstDateISO === null || event.dateISO <= worstDateISO),
  )
  const grouped = new Map<string, { amount: number; count: number }>()
  for (const event of adverseEvents) {
    const current = grouped.get(event.title) ?? { amount: 0, count: 0 }
    current.amount += Math.abs(event.amount)
    current.count += 1
    grouped.set(event.title, current)
  }
  const causes = [...grouped.entries()]
    .map(([title, value]) => ({ title, amount: value.amount, count: value.count }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)

  const baseOutcomes = new Map((base.debtOutcomes ?? []).map((item) => [item.debtId, item]))
  const scenarioOutcomes = new Map((scenario.debtOutcomes ?? []).map((item) => [item.debtId, item]))
  const debtIds = new Set([...baseOutcomes.keys(), ...scenarioOutcomes.keys()])
  const debts: ScenarioDebtDelta[] = [...debtIds].map((debtId) => {
    const baseOutcome = baseOutcomes.get(debtId)
    const scenarioOutcome = scenarioOutcomes.get(debtId)
    return {
      debtId,
      name: scenarioOutcome?.name ?? baseOutcome?.name ?? 'Deuda',
      baseInterest: baseOutcome?.totalInterest ?? 0,
      scenarioInterest: scenarioOutcome?.totalInterest ?? 0,
      basePayoffDateISO: baseOutcome?.payoffDateISO ?? null,
      scenarioPayoffDateISO: scenarioOutcome?.payoffDateISO ?? null,
    }
  })
  const debtInterestDelta =
    debts.reduce((total, debt) => total + debt.scenarioInterest, 0) -
    debts.reduce((total, debt) => total + debt.baseInterest, 0)

  const totals = monthlyRecurringTotals(state)
  const monthlySurplus = totals.income - totals.expenses - totals.debt
  const monthlyCost =
    Math.max(0, patch.extraMonthlyExpense) +
    Math.max(0, -patch.extraMonthlyIncome) +
    Math.max(0, patch.extraDebtMonthlyPayment) +
    (patch.newDebt !== undefined
      ? estimateMonthlyPayment(
          patch.newDebt.principal,
          patch.newDebt.annualRateEA,
          patch.newDebt.termMonths,
        )
      : 0)
  const over = monthlyCost - Math.max(0, monthlySurplus)
  const sustainability =
    monthlyCost > 0
      ? {
          monthlySurplus,
          monthlyCost,
          over,
        }
      : null

  const endDelta = scenario.projectedEndTotal - base.projectedEndTotal
  const interestDelta = scenario.projectedTotalInterestEarned - base.projectedTotalInterestEarned
  const metrics: ScenarioMetric[] = [
    {
      key: 'margin',
      label: 'Margen mínimo',
      base: formatCOP(baseMargin),
      scenario: formatCOP(scenarioMargin),
      delta: signedMoney(scenarioMargin - baseMargin),
      tone: moneyTone(scenarioMargin - baseMargin),
    },
    {
      key: 'first-breach',
      label: 'Primer cruce',
      base: baseFirst === null ? 'Sin cruce' : formatSpanishDate(baseFirst.dateISO, 'short'),
      scenario:
        scenarioFirst === null ? 'Sin cruce' : formatSpanishDate(scenarioFirst.dateISO, 'short'),
      delta:
        baseFirst === null && scenarioFirst === null
          ? '—'
          : baseFirst === null
            ? 'Aparece'
            : scenarioFirst === null
              ? 'Desaparece'
              : scenarioFirst.dateISO < baseFirst.dateISO
                ? 'Antes'
                : scenarioFirst.dateISO > baseFirst.dateISO
                  ? 'Después'
                  : 'Igual',
      tone:
        baseFirst === null && scenarioFirst === null
          ? 'neutral'
          : scenarioFirst === null
            ? 'positive'
            : baseFirst === null
              ? 'negative'
              : scenarioFirst.dateISO > baseFirst.dateISO
                ? 'positive'
                : scenarioFirst.dateISO < baseFirst.dateISO
                  ? 'negative'
                  : 'neutral',
    },
  ]

  if (baseBreachDays > 0 || scenarioBreachDays > 0) {
    metrics.push(
      {
        key: 'breach-days',
        label: 'Días bajo el piso',
        base: String(baseBreachDays),
        scenario: String(scenarioBreachDays),
        delta: signedCount(scenarioBreachDays - baseBreachDays),
        tone: daysTone(baseBreachDays, scenarioBreachDays),
      },
      {
        key: 'worst-deficit',
        label: 'Déficit máximo',
        base: formatCOP(baseWorst?.deficit ?? 0),
        scenario: formatCOP(scenarioWorst?.deficit ?? 0),
        delta: signedMoney((scenarioWorst?.deficit ?? 0) - (baseWorst?.deficit ?? 0)),
        tone: moneyTone((baseWorst?.deficit ?? 0) - (scenarioWorst?.deficit ?? 0)),
      },
    )
  }

  metrics.push({
    key: 'end',
    label: `Saldo a ${input.horizonDays} días`,
    base: formatCOP(base.projectedEndTotal, { compact: true }),
    scenario: formatCOP(scenario.projectedEndTotal, { compact: true }),
    delta: signedMoney(endDelta),
    tone: moneyTone(endDelta),
  })

  if (interestDelta !== 0) {
    metrics.push({
      key: 'interest',
      label: 'Rendimientos',
      base: formatCOP(base.projectedTotalInterestEarned, { compact: true }),
      scenario: formatCOP(scenario.projectedTotalInterestEarned, { compact: true }),
      delta: signedMoney(interestDelta),
      tone: moneyTone(interestDelta),
    })
  }
  const debtTouched =
    (patch.extraDebtMonthlyPayment ?? 0) > 0 ||
    (patch.extraDebtOneTimePayment ?? 0) > 0 ||
    patch.newDebt !== undefined
  const debtChanged = debts.some(
    (debt) =>
      debt.baseInterest !== debt.scenarioInterest ||
      debt.basePayoffDateISO !== debt.scenarioPayoffDateISO,
  )
  if (debts.length > 0 && (debtTouched || debtChanged)) {
    const basePayoffs = debts.map((debt) => debt.basePayoffDateISO)
    const scenarioPayoffs = debts.map((debt) => debt.scenarioPayoffDateISO)
    const basePayoff =
      basePayoffs.length > 0 && basePayoffs.every((date): date is string => date !== null)
        ? ([...basePayoffs].sort().at(-1) ?? null)
        : null
    const scenarioPayoff =
      scenarioPayoffs.length > 0 && scenarioPayoffs.every((date): date is string => date !== null)
        ? ([...scenarioPayoffs].sort().at(-1) ?? null)
        : null
    // The aggregate date requires every debt to pay off inside the horizon,
    // so it masks a scenario that liquidates the targeted debt (e.g. a big
    // extra payment plus the projected quota) while another debt remains
    // beyond the horizon. Fall back to that debt so the payoff is visible
    // instead of reading "Más allá" for both. The fallback is deliberately
    // narrow: only the explicitly targeted debt, or — with no target — a
    // real debt that newly liquidates, and never when the scenario adds a
    // new debt (which would mask the worsened aggregate date).
    const focusDebt =
      scenarioPayoff === null && patch.newDebt === undefined
        ? patch.extraDebtTargetId !== undefined
          ? debts.find(
              (debt) =>
                debt.debtId === patch.extraDebtTargetId && debt.scenarioPayoffDateISO !== null,
            )
          : [...debts]
              .filter(
                (debt) =>
                  debt.debtId !== 'scenario-new-debt' &&
                  debt.scenarioPayoffDateISO !== null &&
                  debt.basePayoffDateISO === null,
              )
              .sort((a, b) =>
                (b.scenarioPayoffDateISO ?? '').localeCompare(a.scenarioPayoffDateISO ?? ''),
              )[0]
        : undefined
    const shownBasePayoff = focusDebt !== undefined ? focusDebt.basePayoffDateISO : basePayoff
    const shownScenarioPayoff =
      focusDebt !== undefined ? focusDebt.scenarioPayoffDateISO : scenarioPayoff
    const payoffDelta =
      shownBasePayoff === null && shownScenarioPayoff === null
        ? '—'
        : shownScenarioPayoff === null
          ? 'Más allá'
          : shownBasePayoff === null
            ? 'Dentro'
            : shownScenarioPayoff < shownBasePayoff
              ? 'Antes'
              : shownScenarioPayoff > shownBasePayoff
                ? 'Después'
                : 'Igual'
    metrics.push({
      key: 'debt-interest',
      label: 'Intereses de deuda',
      base: formatCOP(
        debts.reduce((total, debt) => total + debt.baseInterest, 0),
        {
          compact: true,
        },
      ),
      scenario: formatCOP(
        debts.reduce((total, debt) => total + debt.scenarioInterest, 0),
        {
          compact: true,
        },
      ),
      delta: signedMoney(debtInterestDelta),
      tone: moneyTone(-debtInterestDelta),
    })
    metrics.push({
      key: 'debt-payoff',
      label: focusDebt !== undefined ? `Deuda libre · ${focusDebt.name}` : 'Deuda libre',
      base:
        shownBasePayoff === null
          ? 'Más allá del horizonte'
          : formatSpanishDate(shownBasePayoff, 'short'),
      scenario:
        shownScenarioPayoff === null
          ? 'Más allá del horizonte'
          : formatSpanishDate(shownScenarioPayoff, 'short'),
      delta: payoffDelta,
      tone:
        payoffDelta === 'Antes' || payoffDelta === 'Dentro'
          ? 'positive'
          : payoffDelta === 'Después' || payoffDelta === 'Más allá'
            ? 'negative'
            : 'neutral',
    })
  }

  const scenarioWorstDate = scenarioWorst?.dateISO ?? scenario.lowestPoint?.dateISO
  let headline = 'Sin cambios relevantes'
  let detail = 'El escenario no altera el resultado de forma perceptible.'

  if (verdict === 'safe') {
    headline = 'Te mantienes sobre tu piso'
    detail =
      floor > 0
        ? `Tu margen mínimo es ${formatCOP(scenarioMargin)}${scenarioWorstDate ? ` el ${formatSpanishDate(scenarioWorstDate, 'medium')}` : ''}.`
        : `No definiste un piso; tu punto más bajo es ${formatCOP(scenario.lowestPoint?.total ?? 0)}.`
  } else if (verdict === 'tight') {
    headline = 'Quedas justo en el piso'
    detail = `Tu punto más bajo es ${formatCOP(scenario.lowestPoint?.total ?? 0)}${scenarioWorstDate ? ` el ${formatSpanishDate(scenarioWorstDate, 'medium')}` : ''}; no tienes colchón.`
  } else if (verdict === 'dip') {
    headline = `Bajas del piso ${scenarioBreachDays} ${scenarioBreachDays === 1 ? 'día' : 'días'}`
    detail = `Desde el ${formatSpanishDate(scenarioFirst!.dateISO, 'medium')}; el déficit máximo es ${formatCOP(scenarioWorst?.deficit ?? 0)}.`
  } else if (verdict === 'negative') {
    headline = 'Quedas en negativo'
    detail = baseNegative
      ? `Tu punto más bajo es ${formatCOP(scenario.lowestPoint?.total ?? 0)} el ${formatSpanishDate(scenario.lowestPoint?.dateISO ?? todayISO, 'medium')}.`
      : `El ${formatSpanishDate(scenario.lowestPoint?.dateISO ?? todayISO, 'medium')} llegas a ${formatCOP(scenario.lowestPoint?.total ?? 0)}.`
  } else if (verdict === 'improves') {
    headline = scenarioNegative
      ? 'Sigues en negativo'
      : scenarioFirst
        ? 'Sigues bajo el piso algunos días'
        : 'Mejoras tu margen'
    if (scenarioFirst === null && baseFirst !== null) {
      detail = 'Sales del piso durante todo el horizonte.'
    } else if (
      baseWorst !== null &&
      scenarioWorst !== null &&
      scenarioWorst.deficit < baseWorst.deficit
    ) {
      detail = `El déficit máximo baja de ${formatCOP(baseWorst.deficit)} a ${formatCOP(scenarioWorst.deficit)}.`
    } else if (
      baseFirst !== null &&
      scenarioFirst !== null &&
      baseFirst.dateISO !== scenarioFirst.dateISO
    ) {
      detail = `El primer cruce pasa del ${formatSpanishDate(baseFirst.dateISO, 'short')} al ${formatSpanishDate(scenarioFirst.dateISO, 'short')}.`
    } else {
      detail = `Terminas con ${signedMoney(endDelta)} frente a la base.`
    }
  }

  return {
    verdict,
    headline,
    detail,
    margin: {
      base: baseMargin,
      scenario: scenarioMargin,
      delta: scenarioMargin - baseMargin,
      scenarioDateISO: scenario.lowestPoint?.dateISO ?? null,
    },
    firstBreach: { base: baseFirst, scenario: scenarioFirst },
    worstBreach: { base: baseWorst, scenario: scenarioWorst },
    breachDays: { base: baseBreachDays, scenario: scenarioBreachDays },
    endDelta,
    interestDelta,
    debts,
    debtInterestDelta,
    sustainability,
    causes,
    metrics,
  }
}
