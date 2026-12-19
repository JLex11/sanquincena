import {
  generateDebtSchedule,
  nextPaymentMonthStart,
  simulateExtraDebtPayment,
} from '../../amortization'
import { debtScheduleTotal } from '../../cardBilling'
import { compareCreditOffers } from '../../creditSimulator'
import { buildDebtPlan } from '../../debtPlan'
import { addDaysISO, clampDayOfMonth, formatCOP, formatSpanishDate } from '../../format'
import type { ResolvedPayCycle } from '../../payCycle'
import { projectCashFlow } from '../../projection'
import { computeSafeToSpend } from '../../safeToSpend'
import type { Debt, FinancialState, ProjectionResult, SimulationPatch } from '../../types'
import { parseAmounts } from '../amounts'
import { normalizeText } from '../normalize'
import type { ChatAnswer, QuerySpec, ToolTopic } from './types'

const DELAY =
  /\b(retrasa|retrasan|retraso|demora|demoran|atrasan|atrasa|tarde|aplazan|retrasar|aplazo|aplaza)\b/

export function detectFinanceTopic(text: string): ToolTopic | undefined {
  const card = /\btarjetas?\b/.test(text)
  if (
    card &&
    /\b(corte|corta|cortan|vence|vencen|vencimiento|fecha limite|(?:dia|fecha) de pago|pago limite|limite de pago|cuando (?:tengo que |debo |me toca )?pag(?:o|ar)|cuando se paga)\b/.test(
      text,
    )
  )
    return 'card'
  if (
    /\b(deudas?|creditos?|prestamos?|tarjetas?)\b/.test(text) &&
    /\b(prioriza|priorizar|priorizo|prioridad|primero|primera|orden|avalancha|bola de nieve|plan de (?:pagos?|deudas)|salir de (?:mis |las )?deudas|libre de deudas)\b/.test(
      text,
    )
  )
    return 'debt_plan'
  if (
    /\b(abonos?|abonar|prepago|pago anticipado|pago extra)\b/.test(text) &&
    /\b(simula|simular|si|puedo|podria|cuanto|ahorro|intereses|pasaria|conviene|simulacion)\b/.test(
      text,
    )
  )
    return 'prepayment'
  if (
    /\b(creditos?|prestamos?|financiacion|financiar|ofertas?|tasas?)\b/.test(text) &&
    /\b(compara|comparar|comparacion|simula|simular|simulacion|ofertas?|versus|vs|conviene|barato|meses)\b/.test(
      text,
    ) &&
    !card
  )
    return 'credit'
  if (
    /\b(si|simula|simular|escenario|simulacion)\b/.test(text) &&
    (DELAY.test(text) ||
      /\b(sube|suben|aumenta|aumento|baja|bajan|reduzco|disminuye|cambio|ajusto|cancelo|elimino|quito|dejo de pagar)\b/.test(
        text,
      ))
  )
    return 'scenario'
  return undefined
}

type Rows = Extract<ChatAnswer, { kind: 'metric' }>['detail'] & { kind: 'tool' }

function metric(
  title: string,
  amount: number,
  caption: string,
  rows: Rows['rows'] = [],
  overline = 'Simulación',
): ChatAnswer {
  return {
    kind: 'metric',
    title,
    amount,
    caption,
    overline,
    filter: {},
    detail: { kind: 'tool', rows },
  }
}

function clarify(
  title: string,
  body: string,
  options: { id: string; name: string }[] = [],
): ChatAnswer {
  return {
    kind: 'clarify',
    title,
    body,
    suggestions: options.map(({ id, name }) => ({ label: name, patch: { selectionId: id } })),
  }
}

const GENERIC_DEBT_TOKENS = new Set([
  'credito',
  'creditos',
  'tarjeta',
  'tarjetas',
  'prestamo',
  'prestamos',
  'cuenta',
  'banco',
  'cuota',
  'cuotas',
  'deuda',
  'deudas',
])

function distinctiveTokens(name: string): string[] {
  return normalizeText(name)
    .text.split(/\s+/)
    .filter((token) => token.length >= 4 && !GENERIC_DEBT_TOKENS.has(token))
}

function mentions(text: string, name: string): boolean {
  const key = normalizeText(name).text
  return !!key && ` ${text} `.includes(` ${key} `)
}

function mentionsDebtToken(text: string, name: string): boolean {
  const padded = ` ${text} `
  return distinctiveTokens(name).some((token) => padded.includes(` ${token} `))
}

function amountIn(text: string) {
  const amounts = parseAmounts(text)
  const amount = amounts[0]
  return amounts.length === 1 &&
    amount &&
    !amount.ambiguous &&
    Number.isSafeInteger(amount.value) &&
    amount.value > 0
    ? amount.value
    : undefined
}

function nextCalendarDate(todayISO: string, day: number) {
  const { year, month } = nextPaymentMonthStart(todayISO, day)
  return clampDayOfMonth(year, month, day)
}

function cardAnswer(cards: Debt[], state: FinancialState, todayISO: string): ChatAnswer {
  const rows = cards.map((card) => {
    const cutoff = nextCalendarDate(todayISO, card.cutoffDay)
    const next = generateDebtSchedule(card, card.scheduleStartDateISO ?? state.anchorDateISO, 1)
      .rows[0]
    const due = next?.dateISO ?? nextCalendarDate(todayISO, card.paymentDay)
    const label = !next ? 'Día habitual de pago' : due < todayISO ? 'Pago vencido el' : 'Pago el'
    return {
      id: card.id,
      label: card.name,
      amount: next?.payment ?? 0,
      caption: `Corte el ${formatSpanishDate(cutoff)}. ${label} ${formatSpanishDate(due)}.`,
    }
  })
  return metric(
    rows.length === 1 ? rows[0]!.label : 'Próximas cuotas',
    rows.reduce((total, row) => total + row.amount, 0),
    rows.length === 1
      ? rows[0]!.caption
      : 'Los valores corresponden a la primera cuota pendiente de cada tarjeta.',
    rows.length === 1 ? [] : rows,
    'Tarjetas',
  )
}

function planAnswer(text: string, state: FinancialState, todayISO: string): ChatAnswer {
  const strategy = /bola de nieve|menor saldo/.test(text) ? 'snowball' : 'avalanche'
  const extraMonthly = amountIn(text)
  if (
    parseAmounts(text).length &&
    (!extraMonthly || !/\b(mensuales?|al mes|cada mes|por mes)\b/.test(text))
  )
    return clarify(
      '¿Cuál es el extra mensual?',
      'Para simular el plan, indica un monto como «200 mil extra al mes».',
    )
  const plan = buildDebtPlan(state.debts, { strategy, todayISO, extraMonthly: extraMonthly ?? 0 })
  const first = plan.items.find((d) => d.debtId === plan.targetDebtId)
  if (!first) return clarify('Sin deudas activas', 'Puedes agregarlas en Plan → Deudas y cobros.')
  const method = strategy === 'snowball' ? 'menor saldo' : 'mayor tasa'
  const end = plan.debtFreeDateISO
    ? `Fin estimado el ${formatSpanishDate(plan.debtFreeDateISO)}.`
    : 'Con estas cuotas no se proyecta el pago completo.'
  return metric(
    `Primero ${first.name}`,
    first.balance,
    `La simulación prioriza el saldo por ${method} y mantiene las cuotas${plan.extraMonthly ? ` con un extra mensual de ${formatCOP(plan.extraMonthly)}` : ' sin abonos adicionales'}. ${end}`,
    plan.items.map((item) => ({
      id: item.debtId,
      label: `${item.order}. ${item.name}`,
      amount: item.balance,
      caption: `${Number((item.annualRateEA * 100).toFixed(2))}% E.A. · Cuota ${formatCOP(item.monthlyPayment)}`,
    })),
    'Plan de pago',
  )
}

function creditAnswer(raw: string): ChatAnswer {
  const text = normalizeText(raw).text
  const rates = Array.from(text.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g), (m) =>
    Number(m[1]!.replace(',', '.')),
  )
  const terms = Array.from(text.matchAll(/(\d+)\s*(?:meses|cuotas)\b/g), (m) => Number(m[1]))
  const amount = amountIn(text.replace(/\d+(?:[.,]\d+)?\s*%|\d+\s*(?:meses|cuotas)\b/g, ' '))
  const count = Math.max(rates.length, terms.length)
  const compare = /\b(compara|comparar|comparacion|vs|versus|conviene|ofertas)\b/.test(text)
  if (
    !amount ||
    !rates.length ||
    !terms.length ||
    rates.some((r) => r > 1000) ||
    terms.some((t) => t < 1 || t > 120) ||
    (compare && count < 2) ||
    count > 2 ||
    /\b(mensual|mv|nominal|mes vencido|anual nominal)\b|%\s*(?:al|por) mes/.test(text) ||
    /-\s*\d/.test(raw)
  ) {
    return clarify(
      'Indica monto, plazo y tasa efectiva anual',
      'Usa un mismo capital y plazos de 1 a 120 meses. Por ejemplo, «Compara créditos de 5 millones al 18% E.A. y al 22% E.A. a 24 meses».',
    )
  }
  const result = compareCreditOffers(
    Array.from({ length: count }, (_, index) => ({
      name: index === 0 ? 'Oferta A' : 'Oferta B',
      principal: amount,
      annualRateEA: (rates[index] ?? rates[0]!) / 100,
      termMonths: terms[index] ?? terms[0]!,
    })),
  )
  if (
    result.cheapestIndex === null ||
    result.offers.some((o) => !o.payoffWithinTerm || !Number.isSafeInteger(o.totalPaid))
  )
    return clarify(
      'Revisa las condiciones',
      'Alguna oferta no se puede evaluar con el monto, plazo y tasa indicados.',
    )
  const best = result.offers[result.cheapestIndex]!
  const difference = result.savings
    ? `Ahorras ${formatCOP(result.savings)} en total.`
    : 'Ambas cuestan lo mismo.'
  return metric(
    count > 1 ? `Menor pago total · ${best.name}` : 'Cuota mensual',
    count > 1 ? best.totalPaid : best.monthlyPayment,
    `Capital de ${formatCOP(amount)}. ${count > 1 ? `${difference} ` : ''}Sin seguros ni cargos adicionales.`,
    result.offers.map((o) => ({
      label: `${o.name} · ${Number((o.annualRateEA * 100).toFixed(3))}% E.A.`,
      amount: o.totalPaid,
      caption: `${o.termMonths} cuotas de ${formatCOP(o.monthlyPayment)} · Intereses ${formatCOP(o.totalInterest)}`,
    })),
  )
}

function scenarioAnswer(
  spec: QuerySpec,
  text: string,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const delay = DELAY.test(text)
  const income = /\b(salario|nomina|sueldo|ingreso|quincena|pagan)\b/.test(text)
  const rules = state.rules.filter(
    (rule) => rule.active && (delay || income ? rule.kind === 'income' : rule.frequency !== 'once'),
  )
  if (!rules.length)
    return clarify(
      'Sin movimientos para simular',
      delay || income
        ? 'Registra un ingreso en Plata.'
        : 'Registra un movimiento recurrente en Plata.',
    )
  const matched = rules.filter((r) =>
    spec.selectionId ? r.id === spec.selectionId : mentions(text, r.title),
  )
  const rule = matched.length === 1 ? matched[0] : undefined
  if (!rule)
    return clarify(
      'Elige el movimiento',
      'La simulación solo afecta a la regla seleccionada.',
      (matched.length ? matched : rules).map((r) => ({ id: r.id, name: r.title })),
    )
  const patch: SimulationPatch = {
    enabled: true,
    extraMonthlyIncome: 0,
    extraMonthlyExpense: 0,
    extraDebtMonthlyPayment: 0,
    oneTimeDeltaToday: 0,
  }
  let explanation: string
  if (delay) {
    const days = Number(text.match(/\b(\d+) dias?\b/)?.[1])
    if (!days || days > 90)
      return clarify('¿Cuántos días de retraso?', 'Indica de 1 a 90 días para el próximo ingreso.')
    const event = projection.timelineEvents.find(
      (e) => e.ruleId === rule.id && !e.paid && !e.skipped && e.scheduledDateISO >= todayISO,
    )
    if (!event || event.paidAmount)
      return clarify(
        'Ingreso no disponible',
        'El próximo ingreso debe estar pendiente y sin abonos parciales.',
      )
    patch.incomeDelay = { ruleId: rule.id, originalDateISO: event.originalDateISO, delayDays: days }
    explanation = `El ingreso del ${formatSpanishDate(event.scheduledDateISO)} se movería al ${formatSpanishDate(addDaysISO(event.scheduledDateISO, days))}.`
  } else if (/\b(cancelo|elimino|quito|dejo de pagar)\b/.test(text)) {
    patch.ruleAdjustments = { [rule.id]: { active: false } }
    explanation = 'Sin los próximos movimientos de esta regla.'
  } else {
    const value = amountIn(text)
    if (!value || text.includes('%'))
      return clarify(
        'Indica el nuevo valor',
        'Por ejemplo, «¿Qué pasa si sube el arriendo a 900 mil?».',
      )
    const amount = /\b(en|por) \$?\d/.test(text)
      ? rule.amount + (/\b(baja|bajan|reduzco|disminuye)\b/.test(text) ? -value : value)
      : value
    if (amount <= 0 || !Number.isSafeInteger(amount))
      return clarify(
        'Revisa el ajuste',
        'El nuevo valor debe ser positivo y estar expresado en pesos enteros.',
      )
    patch.ruleAdjustments = { [rule.id]: { amount } }
    explanation = `El monto pasaría de ${formatCOP(rule.amount)} a ${formatCOP(amount)}.`
  }
  const options = { startDateISO: todayISO, horizonDays: 90, includeTimelineEvents: false }
  const base = projectCashFlow(state, options)
  const changed = projectCashFlow(state, { ...options, simulation: patch })
  if (!base.lowestPoint || !changed.lowestPoint || base.error || changed.error)
    return clarify('Proyección no disponible', 'Revisa los importes de la simulación.')
  const low = changed.lowestPoint
  return metric(
    `Saldo mínimo · ${rule.title}`,
    low.total,
    `${explanation} El mínimo sería el ${formatSpanishDate(low.dateISO)}. ${low.belowFloor ? 'Estaría por debajo del colchón.' : 'El colchón se mantendría cubierto.'}`,
    [
      { label: 'Mínimo sin cambios', amount: base.lowestPoint.total },
      { label: 'Saldo final simulado', amount: changed.projectedEndTotal },
      { label: 'Diferencia al final', amount: changed.projectedEndTotal - base.projectedEndTotal },
    ],
    'Simulación de 90 días',
  )
}

export function buildFinanceAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  const raw = spec.toolText ?? ''
  const text = normalizeText(raw).text
  if (spec.topic === 'credit') return creditAnswer(raw)
  if (spec.topic === 'scenario') return scenarioAnswer(spec, text, state, todayISO, projection)
  if (spec.topic === 'debt_plan') return planAnswer(text, state, todayISO)
  const card = spec.topic === 'card'
  const eligible = state.debts.filter(
    (d) => d.active && (card ? d.kind === 'credit_card' : debtScheduleTotal(d) > 0),
  )
  const exactMatches = eligible.filter((d) =>
    spec.selectionId
      ? d.id === spec.selectionId
      : mentions(text, d.name) || (d.cardLast4 && mentions(text, d.cardLast4)),
  )
  const matches =
    exactMatches.length > 0 || spec.selectionId
      ? exactMatches
      : eligible.filter((d) => mentionsDebtToken(text, d.name))
  if (!eligible.length)
    return clarify(
      card ? 'Sin tarjetas activas' : 'Sin deuda pendiente',
      'Consulta Plan → Deudas y cobros.',
    )
  if (spec.selectionId && !matches.length)
    return clarify('La selección ya no está activa', 'Selecciona otra opción.', eligible)
  const debts = matches.length ? matches : eligible
  if (card) return cardAnswer(debts, state, todayISO)
  const debt = debts.length === 1 ? debts[0] : undefined
  if (!debt)
    return clarify('¿A qué deuda quieres abonar?', 'Elige una deuda para simular el abono.', debts)
  const start = debt.scheduleStartDateISO ?? state.anchorDateISO
  const due = generateDebtSchedule(debt, start, 1).rows[0]
  if (due && due.dateISO < todayISO)
    return clarify(
      `Cuota atrasada · ${debt.name}`,
      `Pon al día la cuota del ${formatSpanishDate(due.dateISO)} antes de simular un abono.`,
    )
  const available = computeSafeToSpend({
    state,
    events: projection.timelineEvents,
    goals: state.goals ?? [],
    todayISO,
    cycle,
  }).available
  const amount = amountIn(text)
  if (/\b(mensuales?|cada mes|al mes|por mes|cada quincena|semanales?)\b/.test(text))
    return clarify(
      '¿Quieres simular abonos mensuales?',
      'Para simular un extra recurrente, escribe «Plan de pago de deudas con 200 mil extra al mes».',
    )
  if (!amount && (parseAmounts(text).length || !/\bcuanto (?:puedo|podria)\b/.test(text)))
    return clarify(
      '¿Cuánto quieres abonar?',
      'Indica un monto completo, por ejemplo «Simula un abono de 200 mil».',
    )
  if (!amount)
    return metric(
      `Disponible para abonar · ${debt.name}`,
      Math.min(Math.max(0, available), debtScheduleTotal(debt)),
      `Límite según el saldo de la deuda y el disponible ${cycle.source === 'estimated' ? 'estimado' : `hasta el ${formatSpanishDate(cycle.nextPaydayISO)}`}. Descuenta la reserva, las metas y los pagos pendientes.`,
    )
  const result = simulateExtraDebtPayment(debt, amount, start)
  const warning =
    result.cappedExtraAmount > available ? ' El abono supera el disponible para gastar.' : ''
  const savings = result.interestSaved
  return metric(
    savings === null ? `Abono único · ${debt.name}` : `Ahorro de intereses · ${debt.name}`,
    savings ?? result.cappedExtraAmount,
    `Abono simulado de ${formatCOP(result.cappedExtraAmount)}. ${savings === null ? 'No hay un plazo completo para estimar el ahorro.' : `Reducción del plazo en meses · ${result.monthsSaved}.`}${warning}`,
    [
      { label: 'Saldo antes del abono', amount: debtScheduleTotal(debt) },
      { label: 'Saldo después', amount: debtScheduleTotal(debt) - result.cappedExtraAmount },
    ],
  )
}
