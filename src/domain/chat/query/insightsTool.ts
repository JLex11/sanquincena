import { buildClosingSummary } from '../../closing'
import { formatCOP, formatSpanishDate } from '../../format'
import { describeRuleSchedule } from '../../frequency'
import { payPeriods, type ResolvedPayCycle } from '../../payCycle'
import { monthlyEquivalent } from '../../payroll/detect'
import { totalPocketBalance } from '../../pockets'
import { cadenceToFrequency, recurrenceCadenceLabel } from '../../recurrence/cadence'
import { detectRecurrencePatterns } from '../../recurrence/detect'
import { subscriptionImpact, subscriptionPatterns } from '../../recurrence/subscriptions'
import type { FinancialState, ProjectionResult } from '../../types'
import { normalizePhrase } from '../normalize'
import { parseQueryPeriod } from './period'
import { isFutureProjection } from './projectionText'
import type { ChatAnswer, QuerySpec, ToolTopic } from './types'

export function detectInsightsTopic(text: string): ToolTopic | undefined {
  if (/\bsub?scri(?:pcion(?:es)?|t[oa]s?)\b/.test(text)) return 'subscriptions'
  if (
    /\b(?:colchon|piso de (?:liquidez|seguridad)|saldo (?:minimo protegido|protegido)|reserva de liquidez)\b/.test(
      text,
    )
  )
    return 'floor'
  if (
    /\b(?:cerre|cerramos|cerro|cierre|termine|me fue)\b/.test(text) &&
    /\b(?:quincena|semana|ciclo|periodo|mes|nomina)\b/.test(text) &&
    !/\b(?:tarjeta|facturacion|proximo|proxima|voy a|llegar a|hasta el cierre|para el cierre|al cierre)\b/.test(
      text,
    ) &&
    !/\ben que (?:se )?me\b/.test(text) &&
    !isFutureProjection(text)
  )
    return 'closing'
  if (/^(?:(?:mi|el|ultimo|mi ultimo|ver|ver mi|ver el|muestrame el) )?cierre$/.test(text))
    return 'closing'
  if (
    /\b(?:recurrentes?|recurrencias?|periodic[oa]s?|gastos fijos|pagos fijos|ingresos fijos|patrones detectados|se repiten?)\b/.test(
      text,
    )
  )
    return 'recurring'
  return undefined
}

function explain(title: string, body: string): ChatAnswer {
  return { kind: 'clarify', title, body, suggestions: [] }
}

function closingAnswer(
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  const closed = buildClosingSummary(state, cycle, projection.timelineEvents, todayISO)
  if (!closed)
    return explain(
      'Aún no hay cierre',
      'Necesito las fechas de dos cobros para delimitar el último ciclo.',
    )
  const period = `${formatSpanishDate(closed.startISO)} – ${formatSpanishDate(closed.endISO)}`
  if (!closed.hasActivity)
    return explain(
      'Cierre sin movimientos',
      `No hay pagos ni ingresos registrados en el ciclo ${period}.`,
    )
  const pending = closed.pendingCount
    ? ` ${closed.pendingCount === 1 ? 'Quedó 1 pago pendiente' : `Quedaron ${closed.pendingCount} pagos pendientes`} por ${formatCOP(closed.pendingAmount)}, fuera del resultado.`
    : ''
  return {
    kind: 'metric',
    overline: 'Último cierre',
    title: closed.net < 0 ? 'Déficit del ciclo' : 'Resultado del ciclo',
    amount: closed.net,
    caption: `${period}. Ingresos recibidos menos gastos pagados.${pending}`,
    detail: {
      kind: 'tool',
      rows: [
        { label: 'Ingresos recibidos', amount: closed.income },
        { label: 'Gastos pagados', amount: -closed.expenses },
      ],
    },
    secondary: closed.topCategories[0]
      ? {
          label: `Mayor gasto · ${closed.topCategories[0].category}`,
          amount: closed.topCategories[0].amount,
        }
      : undefined,
    footnote:
      cycle.source === 'estimated'
        ? 'Ciclo de pago estimado. Revisa tus días de pago en Preferencias.'
        : undefined,
    filter: {},
  }
}

function floorAnswer(
  state: FinancialState,
  text: string,
  projection: ProjectionResult,
  todayISO: string,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  const period = parseQueryPeriod(text, todayISO, 'future')
  if (period?.id === 'this_semimonth')
    period.endISO = payPeriods(cycle, todayISO).currentEndISO ?? period.endISO
  const start = period && period.startISO > todayISO ? period.startISO : todayISO
  const points = projection.points.filter(
    (p) => p.dateISO >= start && (!period || p.dateISO <= period.endISO),
  )
  const end = points.at(-1)?.dateISO
  const breach = projection.floorBreaches.find(
    (p) => p.dateISO >= start && (!period || p.dateISO <= period.endISO),
  )
  const floor = state.liquidityFloor
  const balance = totalPocketBalance(state)
  const low = points.length
    ? points.reduce((lowest, p) => (p.total < lowest.total ? p : lowest))
    : undefined
  const caption =
    projection.error || !end
      ? 'No hay una proyección disponible para ese periodo.'
      : breach
        ? `El ${formatSpanishDate(breach.dateISO)} te faltarían ${formatCOP(breach.deficit)} para mantener el colchón.`
        : start === end
          ? `El saldo proyectado cubre el colchón el ${formatSpanishDate(end)}.`
          : `El saldo proyectado cubre el colchón del ${formatSpanishDate(start)} al ${formatSpanishDate(end)}.`
  return {
    kind: 'metric',
    overline: 'Colchón',
    title: 'Saldo mínimo configurado',
    amount: floor,
    caption,
    detail: {
      kind: 'tool',
      rows: [
        { label: 'Saldo actual', amount: balance },
        {
          label: balance < floor ? 'Falta hoy' : 'Margen actual',
          amount: Math.abs(balance - floor),
        },
      ],
    },
    secondary:
      !projection.error && low
        ? { label: 'Mínimo proyectado', amount: low.total, caption: formatSpanishDate(low.dateISO) }
        : undefined,
    footnote:
      'El margen es la diferencia frente al colchón, antes de descontar metas y próximos pagos.',
    filter: {},
  }
}

function recurrenceAnswer(
  state: FinancialState,
  todayISO: string,
  text: string,
  subscriptions: boolean,
): ChatAnswer {
  const patterns = detectRecurrencePatterns(state, todayISO)
  if (subscriptions) {
    const candidates = subscriptionPatterns(patterns, patterns, state.rules, todayISO)
    const confirmed = candidates.filter((item) => item.confirmed)
    const matches = confirmed.length ? confirmed : candidates
    if (!matches.length)
      return explain(
        'Sin suscripciones detectadas',
        'Aún no se detectan gastos mensuales o semestrales repetidos en tu historial.',
      )
    const annual = matches.reduce((sum, p) => sum + subscriptionImpact(p), 0)
    return {
      kind: 'metric',
      overline: confirmed.length ? 'Suscripciones' : 'Posibles suscripciones',
      title: 'Costo mensual estimado',
      amount: Math.round(annual / 12),
      caption: confirmed.length
        ? 'Solo suscripciones confirmadas. Cada cobro semestral se reparte entre seis meses.'
        : 'Estimación según pagos repetidos del historial. Revisa cuáles son suscripciones.',
      detail: {
        kind: 'tool',
        rows: matches.map((p) => ({
          id: p.key,
          label: p.title,
          amount: Math.round(subscriptionImpact(p) / 12),
          caption: `${formatCOP(p.amount)} ${recurrenceCadenceLabel(p.cadence)} · ${p.coveredByRuleId !== undefined ? 'Programado' : `Próximo estimado el ${formatSpanishDate(p.pattern.nextExpectedISO)}`}`,
        })),
      },
      secondary: { label: 'Estimado anual', amount: annual },
      filter: {},
    }
  }
  const onlyIncome = /\bingresos?\b/.test(text)
  const onlyExpense = /\b(?:gastos?|pagos?|egresos?)\b/.test(text)
  const kind = onlyExpense === onlyIncome ? undefined : onlyIncome ? 'income' : 'expense'
  const active = state.rules.filter(
    (r) =>
      r.active &&
      r.frequency !== 'once' &&
      r.frequency !== 'monthly_buffer' &&
      (!r.endDateISO || r.endDateISO >= todayISO) &&
      (!kind || r.kind === kind),
  )
  const uncovered = patterns.filter((p) => !p.coveredByRuleId && (!kind || p.kind === kind))
  const rows = [
    ...active.map((r) => ({
      id: r.id,
      label: r.title,
      amount: (r.kind === 'income' ? 1 : -1) * monthlyEquivalent(r),
      caption: `Programado · ${formatCOP(r.amount)} · ${describeRuleSchedule(r)}`,
    })),
    ...uncovered.map((p) => ({
      id: p.key,
      label: p.title,
      amount:
        (p.kind === 'income' ? 1 : -1) *
        monthlyEquivalent({ frequency: cadenceToFrequency(p.cadence), amount: p.amount }),
      caption: `Detectado · ${formatCOP(p.amount)} ${recurrenceCadenceLabel(p.cadence)}`,
    })),
  ]
  if (!rows.length)
    return explain(
      'Sin movimientos recurrentes',
      'No encontré reglas periódicas activas ni patrones repetidos para esa consulta.',
    )
  return {
    kind: 'metric',
    overline: 'Movimientos recurrentes',
    title:
      kind === 'income'
        ? 'Ingresos al mes'
        : kind === 'expense'
          ? 'Gastos al mes'
          : 'Neto mensual estimado',
    amount: rows.reduce((sum, row) => sum + (kind === 'expense' ? -row.amount : row.amount), 0),
    caption: 'Valores mensuales equivalentes. Los patrones detectados sin regla son estimaciones.',
    detail: { kind: 'tool', rows },
    filter: {},
  }
}

export function buildInsightsAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  const text = normalizePhrase(spec.toolText ?? '')
  if (spec.topic === 'closing') return closingAnswer(state, todayISO, projection, cycle)
  if (spec.topic === 'floor') return floorAnswer(state, text, projection, todayISO, cycle)
  return recurrenceAnswer(state, todayISO, text, spec.topic === 'subscriptions')
}
