import type { ScenarioOverlay } from '../../components/chartAnnotations'
import { estimateMonthlyPayment } from '../../domain/amortization'
import { debtScheduleTotal } from '../../domain/cardBilling'
import { addDaysISO, daysBetweenISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { projectCashFlow } from '../../domain/projection'
import type {
  DailyProjectionPoint,
  FinancialState,
  ProjectionResult,
  SimulationPatch,
} from '../../domain/types'
import type { ScenarioInsight } from './scenarioAnalysis'
import { addMonthsISO } from './scenarioSolve'
import { monthlyRecurringTotals, type ScenarioIntent } from './scenarios'

export interface ScenarioResultProps {
  intent: ScenarioIntent
  state: FinancialState
  base: ProjectionResult
  scenario: ProjectionResult
  patch: SimulationPatch
  insight: ScenarioInsight
  todayISO: string
  debtGoalMonths?: number
}

type Marker = ScenarioOverlay['markers'][number]

interface Summary {
  label: string
  value: string
  detail: string
  warning?: boolean
}

export interface Distribution {
  kind: 'expense' | 'financing'
  left: string
  leftAmount: number
  right: string
  rightAmount: number
}

const date = (iso: string) => formatSpanishDate(iso, 'short')
const longDate = (iso: string) =>
  `${Number(iso.slice(-2))} de ${formatSpanishDate(iso, 'monthYear').split(' ')[0]?.toLowerCase()}`
const compact = (value: number) => formatCOP(value, { compact: true })

function capitalCurve(result: ProjectionResult, ids: Set<string>, initial: number) {
  const daily = new Map<string, number>()
  for (const event of result.timelineEvents) {
    if (!event.debtId || !ids.has(event.debtId) || event.skipped || event.paid) continue
    // The one-off prepayment is a scenario movement, not an installment.
    const principal = event.principalAmount ?? (event.source === 'scenario' ? -event.amount : 0)
    daily.set(event.dateISO, (daily.get(event.dateISO) ?? 0) + principal)
  }
  let balance = initial
  const points = result.points.map((point) => {
    balance = Math.max(0, balance - (daily.get(point.dateISO) ?? 0))
    return { ...point, total: balance, belowFloor: false }
  })
  const interest = (result.debtOutcomes ?? []).reduce(
    (sum, item) => (ids.has(item.debtId) ? sum + item.totalInterest : sum),
    0,
  )
  return { points, interest, payoff: points.find((p) => p.total === 0)?.dateISO }
}

export function debtProjection(
  state: FinancialState,
  todayISO: string,
  simulation?: SimulationPatch,
) {
  // A payoff goal can be longer than the cash-flow window. Keep the local
  // lookahead bounded by the longest goal, inclusive of its last installment.
  return projectCashFlow(state, {
    startDateISO: todayISO,
    horizonDays: daysBetweenISO(todayISO, addMonthsISO(todayISO, 36)) + 1,
    simulation,
  })
}

function debtView(props: ScenarioResultProps, base: ProjectionResult, scenario: ProjectionResult) {
  const { state, patch, debtGoalMonths } = props
  const targets = state.debts.filter(
    (d) =>
      d.active && d.balance > 0 && (!patch.extraDebtTargetId || d.id === patch.extraDebtTargetId),
  )
  if (!targets.length || base.error || scenario.error) return undefined
  const ids = new Set(targets.map((d) => d.id))
  const initial = targets.reduce((sum, d) => sum + debtScheduleTotal(d), 0)
  const before = capitalCurve(base, ids, initial)
  const after = capitalCurve(scenario, ids, initial)
  const markers: Marker[] = []
  const end =
    after.payoff && before.payoff ? [after.payoff, before.payoff].sort().at(-1) : undefined
  const last = end
    ? Math.max(2, after.points.findIndex((p) => p.dateISO === end) + 1)
    : after.points.length
  const saved = before.interest - after.interest
  const interest =
    saved >= 0
      ? `Ahorras ${formatCOP(saved)} en intereses`
      : `Pagas ${formatCOP(-saved)} más en intereses`
  let hero: Summary = {
    label: 'Capital pendiente en 36 meses',
    value: formatCOP(after.points.at(-1)?.total ?? initial),
    detail: `${interest} en ese periodo`,
  }
  if (after.payoff) {
    markers.push({ dateISO: after.payoff, label: `Abono · ${date(after.payoff)}` })
    hero = {
      label: 'Terminas de pagar el',
      value: formatSpanishDate(after.payoff),
      detail: end ? interest : `${interest} en 36 meses`,
    }
    if (before.payoff && before.payoff > after.payoff) {
      const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7))
      const monthDiff = monthIndex(before.payoff) - monthIndex(after.payoff)
      const months =
        addMonthsISO(after.payoff, monthDiff) > before.payoff ? monthDiff - 1 : monthDiff
      const days = daysBetweenISO(after.payoff, before.payoff)
      hero = {
        label: 'Terminas de pagar',
        value:
          months > 0
            ? `${months} ${months === 1 ? 'mes' : 'meses'} antes`
            : `${days} ${days === 1 ? 'día' : 'días'} antes`,
        detail: interest,
      }
    }
    if (debtGoalMonths && after.payoff <= addMonthsISO(props.todayISO, debtGoalMonths)) {
      hero = {
        label: 'Abono mensual necesario',
        value: formatCOP(patch.extraDebtMonthlyPayment),
        detail: `para terminar en ${formatSpanishDate(after.payoff, 'monthYear').toLowerCase()}`,
      }
    }
  }
  if (before.payoff && before.payoff !== after.payoff)
    markers.push({
      dateISO: before.payoff,
      label: `Actual · ${date(before.payoff)}`,
      base: true,
      tone: 'neutral',
    })
  return {
    hero,
    markers,
    fullPoints: before.points,
    fullSimulatedPoints: after.points,
    paidOff: !!end,
    points: before.points.slice(0, last),
    simulatedPoints: after.points.slice(0, last),
  }
}

function delayedIncome({ patch, base, scenario }: ScenarioResultProps) {
  const delay = patch.incomeDelay
  if (!delay) return undefined
  const matches = (ev: ProjectionResult['timelineEvents'][number]) =>
    ev.ruleId === delay.ruleId &&
    ev.originalDateISO === delay.originalDateISO &&
    !ev.skipped &&
    !ev.paid
  const original = base.timelineEvents.find(matches)
  if (!original) return undefined
  const startISO = original.dateISO
  const endISO =
    scenario.timelineEvents.find(matches)?.dateISO ??
    addDaysISO(original.scheduledDateISO, delay.delayDays)
  if (endISO <= startISO) return undefined
  const payments = scenario.timelineEvents.filter(
    (ev) =>
      ev.dateISO >= startISO &&
      ev.dateISO < endISO &&
      !ev.paid &&
      !ev.skipped &&
      ev.kind === 'expense' &&
      ev.amount < 0 &&
      ev.source !== 'card_purchase',
  )
  return { startISO, endISO, payments, name: original.title }
}

function minimum(points: DailyProjectionPoint[]) {
  return points.reduce<DailyProjectionPoint | undefined>(
    (min, p) => (!min || p.total < min.total ? p : min),
    undefined,
  )
}

export function presentScenario(
  props: ScenarioResultProps,
  extendedBase?: ProjectionResult,
  extendedScenario?: ProjectionResult,
) {
  const { intent, state, base, scenario, patch, insight, todayISO } = props
  const debt =
    intent === 'debt' && extendedBase && extendedScenario
      ? debtView(props, extendedBase, extendedScenario)
      : undefined
  const delay = intent === 'income-delay' ? delayedIncome(props) : undefined
  const floor = Math.max(0, state.liquidityFloor)
  const end = scenario.points.at(-1)?.dateISO ?? todayISO
  const low = scenario.lowestPoint
  const margin = insight.margin.scenario
  const risk =
    low && margin <= 0
      ? `${low.total < 0 ? 'Saldo negativo' : margin < 0 ? 'Bajo el piso' : floor ? 'Justo en el piso' : 'Sin saldo'} el ${date(low.dateISO)} · ${formatCOP(low.total)}`
      : undefined
  const markers: Marker[] = debt?.markers ?? []
  let points = debt?.points ?? base.points
  let simulatedPoints = debt?.simulatedPoints ?? scenario.points
  let distribution: Distribution | undefined
  let warning = risk
  const delta = insight.endDelta
  let hero: Summary = {
    label: `Al ${longDate(end)} tendrías`,
    value: formatCOP(Math.abs(delta)) + (delta > 0 ? ' más' : delta < 0 ? ' menos' : ''),
    detail:
      delta === 0
        ? 'Sin diferencia al cierre'
        : `Frente a tu proyección actual de ${formatCOP(base.projectedEndTotal)}`,
  }
  if (debt) hero = debt.hero
  else if (intent === 'purchase' || intent === 'income-delay') {
    const inGap = delay
      ? scenario.points.filter((p) => p.dateISO >= delay.startISO && p.dateISO < delay.endISO)
      : []
    const focus = minimum(inGap) ?? low
    const gap = (focus?.total ?? 0) - floor
    const when = longDate(focus?.dateISO ?? todayISO)
    const below = inGap.filter((p) => p.total < floor)
    const firstBelow = below[0]?.dateISO
    const lastBelow = below.at(-1)?.dateISO
    const continuous =
      firstBelow &&
      lastBelow &&
      firstBelow !== lastBelow &&
      daysBetweenISO(firstBelow, lastBelow) + 1 === below.length
    const period =
      continuous && firstBelow.slice(0, 7) === lastBelow.slice(0, 7)
        ? `del ${Number(firstBelow.slice(-2))} al ${longDate(lastBelow)}`
        : `el ${when}`
    if (focus) {
      markers.push({
        dateISO: focus.dateISO,
        label: `Mín. ${compact(focus.total)}`,
        tone: gap < 0 ? 'danger' : 'neutral',
      })
      if (focus.dateISO === low?.dateISO && focus.total >= 0 && (!delay || delay.endISO <= end))
        warning = undefined
    }
    if (delay) {
      markers.push(
        { dateISO: delay.startISO, label: 'Esperado', base: true, tone: 'neutral' },
        { dateISO: delay.endISO, label: `Llega ${date(delay.endISO)}` },
      )
      const from = Math.max(0, daysBetweenISO(todayISO, delay.startISO) - 4)
      const to = daysBetweenISO(todayISO, delay.endISO) + 5
      points = base.points.slice(from, to)
      simulatedPoints = scenario.points.slice(from, to)
    } else if (intent === 'purchase' && patch.oneTimeDeltaToday) {
      const purchase = patch.oneTimeDeltaDateISO ?? todayISO
      if (focus?.dateISO === purchase && markers[0]) {
        markers[0].label = `Compra · mín. ${compact(focus.total)}`
      } else markers.push({ dateISO: purchase, label: `${date(purchase)} · Compra` })
    }
    const condition = floor ? 'mantener tu piso' : 'evitar un saldo negativo'
    hero =
      gap < 0
        ? {
            label: delay ? 'Necesitas cubrir' : 'Te faltarían',
            value: formatCOP(-gap),
            detail: `para ${condition} ${period}`,
            warning: true,
          }
        : {
            label:
              gap === 0
                ? floor
                  ? 'Quedas justo en el piso'
                  : 'Te quedas sin saldo'
                : delay
                  ? 'Puedes cubrir el retraso'
                  : 'Puedes hacer esta compra',
            value: formatCOP(gap),
            detail: `${floor ? 'de margen sobre tu piso' : 'de saldo mínimo'} el ${when}`,
            warning: gap === 0,
          }
    if (
      intent === 'purchase' &&
      (!patch.oneTimeDeltaToday || (patch.oneTimeDeltaDateISO ?? todayISO) > end)
    )
      hero = {
        label: 'Compra',
        value: formatCOP(Math.abs(patch.oneTimeDeltaToday)),
        detail: patch.oneTimeDeltaToday
          ? 'Fuera del periodo proyectado'
          : 'Ingresa el monto para comparar',
      }
    if (intent === 'income-delay' && !delay)
      hero = {
        label: 'Ingreso pendiente',
        value: 'Sin fecha',
        detail: 'Elige un ingreso dentro de la proyección',
      }
    if (delay && delay.endISO > end)
      hero = {
        label: 'Ingreso fuera del periodo',
        value: formatSpanishDate(delay.endISO),
        detail: `Proyección disponible hasta el ${date(end)}`,
        warning: true,
      }
  } else if (intent === 'expense') {
    const totals = monthlyRecurringTotals(state)
    const original = totals.income - totals.expenses - totals.debt
    const available = original - patch.extraMonthlyExpense
    hero = {
      label: available < 0 ? 'Te faltarían' : 'Te quedarían',
      value: formatCOP(Math.abs(available)),
      detail:
        available < 0 ? 'cada mes con este cambio' : 'libres al mes después de tus compromisos',
      warning: available < 0,
    }
    if (patch.extraMonthlyExpense > 0 && available >= 0)
      distribution = {
        kind: 'expense',
        left: 'Gasto nuevo',
        leftAmount: patch.extraMonthlyExpense,
        right: 'Margen mensual',
        rightAmount: available,
      }
  } else if (intent === 'financing' && patch.newDebt) {
    const { principal, termMonths, annualRateEA } = patch.newDebt
    const installment = estimateMonthlyPayment(principal, annualRateEA, termMonths)
    const total = Math.max(principal, installment * termMonths)
    hero = {
      label: 'Cuota mensual estimada',
      value: formatCOP(installment),
      detail: `${termMonths} ${termMonths === 1 ? 'cuota' : 'cuotas'} · ${formatCOP(total)} en total aprox.`,
    }
    distribution = {
      kind: 'financing',
      left: 'Monto financiado',
      leftAmount: principal,
      right: 'Intereses',
      rightAmount: total - principal,
    }
    if (principal <= 0) warning = 'Ingresa un monto para calcular la cuota'
    else if (patch.newDebt.startDateISO > end) warning = 'Primera cuota fuera del periodo'
    else if (!warning && insight.sustainability && insight.sustainability.over > 0)
      warning = `Superas tu excedente mensual en ${formatCOP(insight.sustainability.over)}`
  } else if (intent === 'adjust-rule') {
    hero = {
      label: delta >= 0 ? 'Ahorrarías' : 'Gastarías de más',
      value: formatCOP(Math.abs(delta)),
      detail: `En tu proyección hasta el ${formatSpanishDate(end)}`,
    }
  }
  if (!debt && intent !== 'purchase' && intent !== 'income-delay') {
    if (low && (risk || intent === 'expense' || intent === 'financing'))
      markers.push({
        dateISO: low.dateISO,
        label: `Mín. ${compact(low.total)}`,
        tone: risk ? 'danger' : 'neutral',
      })
    const first = scenario.points.find((p, i) => base.points[i]?.total !== p.total)
    if (intent === 'custom' && patch.oneTimeDeltaToday) {
      markers.push({
        dateISO: patch.oneTimeDeltaDateISO ?? todayISO,
        label: patch.oneTimeDeltaToday > 0 ? 'Ingreso' : 'Compra',
      })
    } else if (first)
      markers.push({
        dateISO: first.dateISO,
        label: intent === 'financing' ? 'Primera cuota' : 'Inicio',
      })
    if (delta)
      markers.push({ dateISO: end, label: formatCOP(delta, { compact: true, signed: true }) })
  }
  return {
    hero,
    warning,
    distribution,
    delay,
    debt,
    points,
    simulatedPoints,
    overlay: { markers, capital: !!debt, interval: delay },
  }
}
