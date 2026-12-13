import { formatCOP, formatSpanishDate } from '../../format'
import { calculateOvertime, HOUR_RATES, type HourKind, monthlyHoursForWeekly } from '../../overtime'
import { calculateFinalSettlement, calculatePayroll } from '../../payroll/calculate'
import { detectSalarySources, selectDetectedSalary, sumSalarySources } from '../../payroll/detect'
import { resolvePayrollParameters } from '../../payroll/parameters'
import { buildPayrollInputs } from '../../payroll/resolve'
import type { FinancialState } from '../../types'
import { parseDates } from '../dates'
import { normalizeText } from '../normalize'
import type { ChatAnswer, QuerySpec, ToolTopic } from './types'

export function detectLaborTopic(text: string): ToolTopic | undefined {
  if (
    /\b(?:metas?|bolsillos?|presupuestos?|gaste|gastado|gastamos|deuda|repartir|distribuir)\b/.test(
      text,
    )
  )
    return
  if (
    /\b(?:liquidacion|si renuncio|si me despiden)\b/.test(text) &&
    !/\b(?:tarjeta|credito|prestamo)\b/.test(text)
  )
    return 'settlement'
  if (/\bcesantias?\b/.test(text))
    return /\binteres(?:es)?\b/.test(text) ? 'severance_interest' : 'severance'
  if (
    /\b(?:horas? extras?|horas? suplementarias?|extras? (?:nocturnas?|diurnas?)|recargos? (?:nocturnos?|dominicales?|festivos?)|horas? (?:dominicales?|festivas?))\b/.test(
      text,
    )
  )
    return 'overtime'
  if (
    /\bvacaciones\b/.test(text) &&
    !/\b(?:ahorr\w*|viaje|gastos?|apartar|costo|cuestan)\b/.test(text)
  )
    return 'vacation'
  if (
    /\b(?:(?:salario|sueldo|nomina) (?:mensual )?(?:net[oa]|liquid[oa])|net[oa] (?:de |del |de mi )?(?:salario|sueldo|nomina)|descuentos de (?:mi |la )?nomina|salario despues de descuentos)\b/.test(
      text,
    )
  )
    return 'net_salary'
}

function ask(title: string, body: string): ChatAnswer {
  return { kind: 'clarify', title, body, suggestions: [] }
}

const missingProfile = () =>
  ask(
    'Faltan datos laborales',
    'Configura el salario y la fecha de ingreso en Plan → Prestaciones para calcular esta estimación.',
  )

function overtime(text: string, salary: number, selection?: string): ChatAnswer {
  const schedule = text.match(/\b(\d+) (?:h|horas) (?:semanales|por semana|a la semana)\b/)
  const weekly = Number(schedule?.[1] ?? 42)
  const work = text.replace(schedule?.[0] ?? '', '')
  const counts = Array.from(
    work.matchAll(/\b(\d+(?:[.,]\d+)?|una)\s*(?:h|horas?|extras?|recargos?)\b/g),
  )
  const raw = counts[0]?.[1]
  const hours =
    raw === 'una' || (!raw && /\bhora extra\b/.test(work)) ? 1 : Number(raw?.replace(',', '.'))
  if (
    counts.length > 1 ||
    !Number.isFinite(hours) ||
    hours <= 0 ||
    weekly <= 0 ||
    weekly > 168 ||
    !Number.isSafeInteger(Math.ceil(hours))
  )
    return ask(
      '¿Cuántas horas y de qué tipo?',
      'Prueba con «¿Cuánto valen 3 horas extra nocturnas?». Para combinar turnos, usa Plan → Horas extra.',
    )
  if (!salary)
    return ask(
      'Falta el salario mensual',
      'Configura tu salario en Prestaciones o escríbelo en Plan → Horas extra.',
    )
  const night = /\bnocturn[oa]s?\b|\bnoche\b/.test(work)
  const day = /\bdiurn[oa]s?\b|\bde dia\b/.test(work)
  const sunday = /\b(?:domingos?|festiv[oa]s?|dominical(?:es)?)\b/.test(work)
  const extra = /\b(?:extras?|suplementarias?)\b/.test(work)
  const kinds: HourKind[] = sunday
    ? extra
      ? ['extra_sunday_day', 'extra_sunday_night']
      : ['sunday_day', 'sunday_night']
    : extra
      ? ['extra_day', 'extra_night']
      : ['night_surcharge']
  const kind =
    kinds.find((k) => k === selection) ??
    (night !== day ? kinds[night ? kinds.length - 1 : 0] : undefined)
  if (!kind)
    return {
      kind: 'clarify',
      title: '¿Qué tipo de hora trabajaste?',
      body: 'Elige el tipo para calcular el valor de las horas indicadas.',
      suggestions: HOUR_RATES.filter((rate) => kinds.includes(rate.kind)).map((rate) => ({
        label: rate.label,
        patch: { selectionId: rate.kind },
      })),
    }
  const result = calculateOvertime({
    monthlySalary: salary,
    monthlyHours: monthlyHoursForWeekly(weekly),
    hours: { [kind]: hours },
  })
  const line = result.lines[0]!
  return {
    kind: 'metric',
    title: line.label,
    overline: 'Estimación',
    amount: line.total,
    caption: `${hours} h a ${formatCOP(line.hourlyPay)} por hora. Salario base de ${formatCOP(salary)} y jornada de ${weekly} h semanales${schedule ? '' : ' (predeterminada)'}. Verifica qué horas ya te pagaron.`,
    detail: { kind: 'tool', rows: [] },
    filter: {},
  }
}

export function buildLaborAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
): ChatAnswer {
  const text = normalizeText(spec.toolText ?? '').text
  const data = state.payroll
    ? buildPayrollInputs({ profile: state.payroll, rules: state.rules, todayISO })
    : undefined
  if (spec.topic === 'overtime') {
    const salary =
      data?.resolution.monthlySalary ||
      sumSalarySources(selectDetectedSalary(detectSalarySources(state.rules)))
    return overtime(text, salary, spec.selectionId)
  }
  if (!data?.resolution.monthlySalary) return missingProfile()
  const { inputs, resolution } = data
  const { topic } = spec
  const base = { kind: 'metric' as const, overline: 'Estimación laboral', filter: {} }
  if (topic === 'settlement') {
    const days = text.match(/\b(\d{1,3}) dias? (?:de salario )?pendientes?\b/)
    const dateText = text.replace(days?.[0] ?? '', '')
    const dates = parseDates(dateText, todayISO)
    const iso = spec.toolText?.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
    const end = iso ?? dates[0]?.dateISO ?? todayISO
    const date = new Date(end)
    const statedDay = dates[0]?.raw.match(/^(?:el )?(\d{1,2}) de /)?.[1]
    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== end ||
      dates.length > 1 ||
      (!iso && !dates.length && /\d|\b(?:proximo|pasado|fin de)\b/.test(dateText)) ||
      (statedDay && Number(statedDay) !== Number(end.slice(-2))) ||
      end < resolution.startDateISO
    )
      return ask(
        'Revisa la fecha de terminación',
        'Elige una fecha válida desde el inicio del contrato en Liquidación.',
      )
    const result = calculateFinalSettlement({
      ...inputs,
      endDateISO: end,
      includePendingSalary: !!days,
      pendingSalaryDays: Number(days?.[1] ?? 0),
    })
    const params = resolvePayrollParameters(Number(end.slice(0, 4)), inputs.parametersOverrides)
    return {
      ...base,
      title: 'Liquidación final',
      amount: result.total,
      caption: `Estimación para un contrato que termina el ${formatSpanishDate(end)}. ${days ? `Incluye ${days[1]} días de salario pendiente.` : 'Sin salario pendiente.'} No incluye indemnización.`,
      footnote: params.fallback ? `Se usan parámetros de ${params.sourceYear}.` : undefined,
      detail: {
        kind: 'tool',
        rows: [
          { label: 'Prima', amount: result.prima.amount },
          { label: 'Cesantías', amount: result.cesantias.amount },
          { label: 'Intereses', amount: result.intereses.amount },
          { label: 'Vacaciones', amount: result.vacations.amount },
          ...(days ? [{ label: 'Salario pendiente', amount: result.pendingSalary }] : []),
        ],
      },
    }
  }
  if (
    /\b(?:ano pasado|proximo ano|ano anterior)\b/.test(text) ||
    Array.from(text.matchAll(/\b(?:19|20)\d{2}\b/g)).some(([year]) => year !== todayISO.slice(0, 4))
  ) {
    return ask(
      'Revisa el período laboral',
      'En el chat puedo estimar tus prestaciones del año en curso. Consulta el historial en Prestaciones.',
    )
  }
  const calculation = calculatePayroll(inputs)
  const footnote = calculation.parametersFallback
    ? 'Revisa los parámetros del año en Prestaciones.'
    : resolution.warnings[0]?.message
  if (topic === 'net_salary') {
    const n = calculation.netSalary
    return {
      ...base,
      title: 'Salario neto mensual',
      amount: n.net,
      caption: 'Según el salario y los descuentos configurados en Prestaciones.',
      footnote,
      detail: {
        kind: 'tool',
        rows: [
          { label: 'Salario bruto', amount: n.gross },
          { label: 'Pago variable', amount: n.variable },
          { label: 'Auxilio de transporte', amount: n.transportAllowance },
          { label: 'Salud', amount: -n.health },
          { label: 'Pensión', amount: -n.pension },
          { label: 'Fondo de solidaridad', amount: -n.fsp },
          { label: 'Retención', amount: -n.withholding },
        ].filter((row) => row.amount !== 0),
      },
    }
  }
  if (topic === 'vacation') {
    const v = calculation.vacations
    return {
      ...base,
      title: `${v.balanceDays.toFixed(1)} días disponibles`,
      overline: 'Vacaciones',
      amount: v.amount,
      footnote,
      caption: `Valor estimado al ${formatSpanishDate(todayISO)}. Has acumulado ${v.accruedDays.toFixed(1)} días este año, con ${v.carryoverDays} de saldo anterior y ${v.takenDays} tomados.`,
      detail: { kind: 'tool', rows: [] },
    }
  }
  const interest = topic === 'severance_interest'
  const payout = interest ? calculation.current.intereses : calculation.current.cesantias
  const accrued = /\b(?:llevo|acumulad[oa]s?|causad[oa]s?|hasta hoy)\b/.test(text)
  return {
    ...base,
    title: interest ? 'Intereses de cesantías' : 'Cesantías',
    overline: accrued ? 'Acumulado a hoy' : `Proyección de ${calculation.currentYear}`,
    amount: accrued ? payout.accruedToDate : payout.amount,
    caption: `${interest ? 'Pago estimado' : 'Consignación estimada al fondo'} el ${formatSpanishDate(payout.payDateISO)}. Base de ${formatCOP(payout.base)}.`,
    secondary: accrued
      ? { label: 'Proyección anual', amount: payout.amount }
      : { label: 'Acumulado a hoy', amount: payout.accruedToDate },
    footnote,
    detail: { kind: 'tool', rows: [] },
  }
}
