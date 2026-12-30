import { currentPayrollPeriod } from '../../businessPayroll/periods'
import { buildPayrollRun } from '../../businessPayroll/run'
import { getBusinessPayrollState } from '../../businessPayroll/types'
import { computeBusinessMonthSummary } from '../../businessSummary'
import { formatCOP, formatSpanishDate } from '../../format'
import type { ResolvedPayCycle } from '../../payCycle'
import type { FinancialState } from '../../types'
import type { ChatAnswer, QuerySpec, ToolTopic } from './types'

export function detectBusinessTopic(text: string): ToolTopic | undefined {
  if (
    /\b(?:como va (?:el mes del |mi |el )?negocio|resultado del (?:mes|negocio)|margen del (?:mes|negocio)|ganancias? del (?:mes|negocio)|utilidad(?:es)? del (?:mes|negocio)|p\s*&\s*g|retiros? del dueno|cuanto (?:gane|gano|dejo|deja) el negocio|ventas? del mes)\b/.test(
      text,
    )
  ) {
    return 'business_summary'
  }
  if (
    /\b(?:cuanto cuesta (?:mi |la )?nomina|costo de (?:mi |la )?nomina|nomina del (?:negocio|equipo|mes)|pila(?: (?:patronal|estimada|del mes|de empleados?))?|cuanto (?:pago|debo pagar) de (?:nomina|pila)|equipo de trabajo|cuantos empleados|prestaciones (?:de mis empleados|del equipo|patronales))\b/.test(
      text,
    )
  ) {
    return 'business_payroll'
  }
  return undefined
}

function businessSummaryAnswer(state: FinancialState, todayISO: string): ChatAnswer {
  const summary = computeBusinessMonthSummary(state, todayISO)
  if (summary.movementCount === 0) {
    return {
      kind: 'clarify',
      title: 'Sin movimientos este mes',
      body: 'Registra ventas o gastos de tu negocio para calcular el resultado y el margen del mes.',
      suggestions: [],
    }
  }
  const rows: { label: string; amount: number }[] = [
    { label: 'Ingresos', amount: summary.income },
    { label: 'Gastos', amount: -summary.expense },
  ]
  if (summary.payrollExpense > 0) {
    rows.push({ label: 'Nómina pagada', amount: -summary.payrollExpense })
  }
  if (summary.ownerDraws > 0) {
    rows.push({ label: 'Retiros del dueño', amount: -summary.ownerDraws })
  }
  const caption =
    summary.marginPct !== null
      ? `Margen del ${summary.marginPct}% sobre ${formatCOP(summary.income)} en ingresos.`
      : `Sin ingresos registrados este mes. Gastos acumulados por ${formatCOP(summary.expense)}.`
  return {
    kind: 'metric',
    overline: 'Resultado del negocio',
    title: summary.operatingMargin >= 0 ? 'Margen operativo del mes' : 'Déficit operativo del mes',
    amount: summary.operatingMargin,
    caption,
    detail: { kind: 'tool', rows },
    filter: {},
  }
}

function businessPayrollAnswer(
  state: FinancialState,
  todayISO: string,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  const payroll = getBusinessPayrollState(state)
  const activeCount = payroll.employees.filter((emp) => emp.active).length
  if (activeCount === 0) {
    return {
      kind: 'clarify',
      title: 'Sin equipo registrado',
      body: 'Agrega empleados o contratistas en Plan → Nómina y equipo para calcular nómina y PILA.',
      suggestions: [],
    }
  }
  const period = currentPayrollPeriod(cycle.days, todayISO)
  const run = buildPayrollRun(state, period, todayISO)
  const pending = run.pendingCount > 0
  const dateLabel = formatSpanishDate(period.payDateISO, 'short')
  const peopleLabel = activeCount === 1 ? '1 persona activa' : `${activeCount} personas activas`
  const pilaNote = payroll.settings.includePilaInProjection
    ? 'PILA incluida en tu proyección.'
    : 'PILA solo informativa (puedes incluirla en Nómina y equipo).'
  const caption = pending
    ? `${peopleLabel} · ${run.pendingCount} por pagar · fecha ${dateLabel}. ${pilaNote}`
    : `${peopleLabel} · periodo pagado por completo (${dateLabel}). ${pilaNote}`
  return {
    kind: 'metric',
    overline: 'Nómina y equipo',
    title: pending ? `Pendiente · ${period.label}` : `Pagado · ${period.label}`,
    amount: pending ? run.totalPendingNet : run.totalPaidNet,
    caption,
    detail: {
      kind: 'tool',
      rows: [
        { label: 'Total periodo', amount: run.totalNet },
        { label: 'PILA patronal estimada / mes', amount: run.totalEmployerPila },
        { label: 'Provisión prestaciones / mes', amount: run.totalMonthlyProvisions },
      ],
    },
    filter: {},
  }
}

export function buildBusinessAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  if (spec.topic === 'business_summary') {
    return businessSummaryAnswer(state, todayISO)
  }
  return businessPayrollAnswer(state, todayISO, cycle)
}
