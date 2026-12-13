import { formatCOP, formatSpanishDate } from '../../format'
import type { ResolvedPayCycle } from '../../payCycle'
import type { FinancialState, VehicleExpenseKind } from '../../types'
import { VEHICLE_EXPENSE_KIND_LABELS } from '../../vehiclePresets'
import {
  activeVehicle,
  buildVehicleSummary,
  type VehicleSavingsItem,
  vehicleNetSpent,
} from '../../vehicles'
import { normalizePhrase } from '../normalize'
import type { ChatAnswer, QuerySpec } from './types'

function matchesExpense(expense: string, title: string, kind?: VehicleExpenseKind) {
  if (kind === expense || (expense === 'tecnomecanica' && kind === 'tecno')) return true
  const name = normalizePhrase(title).replace(/[^a-z0-9]+/g, ' ')
  if (expense === 'tecnomecanica') return /\b(?:tecno|tecnico)( ?mecanica)?\b/.test(name)
  if (expense === 'cambio de aceite') return /\baceite\b/.test(name)
  if (expense === 'llantas') return /\bllantas?\b/.test(name)
  if (expense === 'frenos') return /\bfrenos?\b/.test(name)
  return ` ${name} `.includes(` ${expense} `)
}

function expenseLabel(expense: string) {
  if (expense === 'tecnomecanica') return VEHICLE_EXPENSE_KIND_LABELS.tecno
  return (
    Object.entries(VEHICLE_EXPENSE_KIND_LABELS).find(([kind]) => kind === expense)?.[1] ?? expense
  )
}

function dueLabel(item: VehicleSavingsItem) {
  return `${item.overdue ? 'Venció' : 'Vence'} el ${formatSpanishDate(item.dueDateISO)}`
}

function contributionLine(item: VehicleSavingsItem) {
  const due = dueLabel(item)
  if (!item.remaining) return `${due}. Dinero listo, pago pendiente.`
  if (item.immediate && item.overdue) return `${due}. El pago sigue pendiente.`
  if (item.immediate)
    return `${due}. Sin cobros disponibles hasta el ${formatSpanishDate(item.targetDateISO)}.`
  const count = item.paydaysRemaining
  const advice = item.nextContribution ? '' : ' Ya cubriste el aporte de hoy.'
  return `Faltan ${formatCOP(item.remaining)} · ${count} ${count === 1 ? 'cobro' : 'cobros'} hasta el ${formatSpanishDate(item.targetDateISO)}.${advice}`
}

export function buildVehicleAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  const vehicle = activeVehicle(state.vehicles)
  if (!vehicle) {
    return {
      kind: 'clarify',
      title: 'Sin moto registrada',
      body: 'Registra tu vehículo en Plan → Mi moto para consultar sus gastos y aportes.',
      suggestions: [],
    }
  }
  const expense = spec.vehicleExpense && normalizePhrase(spec.vehicleExpense)
  const view = spec.vehicleView ?? 'contribution'
  const spending = view === 'spent_month' || view === 'spent_year' || view === 'spent_period'
  const overline = expense ? `Mi moto · ${expenseLabel(expense)}` : 'Mi moto'
  const metric = {
    kind: 'metric' as const,
    overline,
    filter: {},
    detail: { kind: 'vehicle' as const, rows: [] },
  }
  // Match historical payments against their frozen labels, even after a rule was deleted.
  if (spending) {
    const ledger = expense
      ? state.ledger?.filter((e) => matchesExpense(expense, e.title, e.vehicleExpenseKind))
      : state.ledger
    if (view === 'spent_period' && !spec.period) {
      return {
        kind: 'clarify',
        title: '¿Qué periodo quieres consultar?',
        body: 'Prueba con «¿Cuánto gasté en la moto el mes pasado?».',
        suggestions: [],
      }
    }
    const caption = 'Pagos registrados, descontando reversiones. Los aportes a metas quedan fuera.'
    if (view === 'spent_period' && spec.period) {
      const { label, startISO, endISO } = spec.period
      return {
        ...metric,
        title: `Gasto real · ${label}`,
        amount: vehicleNetSpent(
          ledger ?? [],
          vehicle.id,
          startISO,
          endISO > todayISO ? todayISO : endISO,
        ),
        caption,
      }
    }
    const month = view === 'spent_month'
    const summary = buildVehicleSummary({ ...state, vehicle, todayISO, cycle, ledger })
    return {
      ...metric,
      title: month ? 'Gasto real de este mes' : 'Gasto real de los últimos 12 meses',
      amount: month ? summary.spentThisMonth : summary.spentLast12Months,
      caption,
    }
  }
  const summary = buildVehicleSummary({
    ...state,
    vehicle,
    todayISO,
    cycle,
    rules: expense
      ? state.rules.filter((r) => matchesExpense(expense, r.title, r.vehicleExpenseKind))
      : state.rules,
  })
  const plan = summary.savingsPlan
  if (view === 'budget' && plan.budgetItems.length) {
    return {
      ...metric,
      title: 'Presupuesto mensual habitual',
      amount: plan.monthlyBudget,
      caption: 'Los aportes para vencimientos se calculan aparte.',
      detail: {
        kind: 'vehicle',
        rows: plan.budgetItems.map((item) => ({
          id: item.ruleId,
          label: item.title,
          amount: item.amount,
        })),
      },
    }
  }
  if (view === 'average' && summary.rules.length) {
    return {
      ...metric,
      title: 'Costo mensual promedio estimado',
      amount: summary.monthlyProvision,
      caption:
        'Incluye gastos recurrentes prorrateados y estimados mensuales. Excluye pagos únicos.',
    }
  }

  const items = plan.items
  if (view === 'budget' || !items.length) {
    const budget = view === 'budget'
    return {
      kind: 'clarify',
      title: expense
        ? `Sin datos de ${expenseLabel(expense)}`
        : budget
          ? 'Sin presupuesto mensual'
          : 'Sin gastos programados',
      body: budget
        ? 'Agrega un estimado mensual en Mi moto para consultar el presupuesto.'
        : 'En Mi moto, programa un documento o mantenimiento con fecha y valor para calcular el ahorro.',
      suggestions: [],
    }
  }

  const remaining = items.reduce((sum, item) => sum + item.remaining, 0)
  const saved = items.reduce((sum, item) => sum + item.saved, 0)
  const unlinked = items.some((item) => !item.goalId)
  const setup = unlinked ? 'Los gastos sin meta cuentan con saldo cero.' : undefined
  if (view === 'dues') {
    const ordered = [...items].sort((a, b) => a.dueDateISO.localeCompare(b.dueDateISO))
    return {
      ...metric,
      title: items.length === 1 ? 'Pago pendiente' : 'Total de próximos pagos',
      amount: items.reduce((sum, item) => sum + item.amount, 0),
      caption: `${ordered[0]!.title} · ${dueLabel(ordered[0]!)}.`,
      detail: {
        kind: 'vehicle',
        rows: ordered.map((item) => ({
          id: item.ruleId,
          label: item.title,
          amount: item.amount,
          caption: `${dueLabel(item)}. ${item.remaining ? `Faltan ${formatCOP(item.remaining)} ${item.immediate ? 'hoy' : `para el ${formatSpanishDate(item.targetDateISO)}`}.` : 'Dinero listo, pago pendiente.'}`,
        })),
      },
    }
  }
  if (view === 'saved' || view === 'remaining') {
    const reserved = view === 'saved'
    return {
      ...metric,
      title: reserved ? 'Ahorro reservado' : 'Falta por ahorrar',
      amount: reserved ? saved : remaining,
      caption: remaining
        ? reserved
          ? `Te faltan ${formatCOP(remaining)} para cubrir los pagos.`
          : `Tienes ${formatCOP(saved)} reservados en tus metas.`
        : 'Dinero listo, pagos pendientes.',
      detail: {
        kind: 'vehicle',
        rows: items.map((item) => ({
          id: item.ruleId,
          label: item.title,
          amount: reserved ? item.saved : item.remaining,
          caption: item.remaining
            ? `${formatCOP(item.amount)} por pagar · ${dueLabel(item)}.`
            : 'Dinero listo, pago pendiente.',
        })),
      },
      footnote: setup,
    }
  }

  const payday = `Aporte del ${formatSpanishDate(plan.nextPaydayISO)}`
  const urgent = plan.immediate > 0
  return {
    ...metric,
    title: urgent ? 'Falta completar hoy' : !remaining ? 'Dinero listo' : payday,
    amount: urgent ? plan.immediate : plan.nextContribution,
    caption: urgent
      ? 'Ya no quedan cobros antes de la fecha objetivo de los gastos que debes cubrir hoy.'
      : remaining
        ? 'Divido lo que faltaba para cada gasto entre los cobros disponibles, redondeo al peso superior y descuento lo aportado hoy.'
        : 'Registra cada pago cuando lo hagas.',
    detail: {
      kind: 'vehicle',
      rows: items.map((item) => ({
        id: item.ruleId,
        label: urgent ? `${item.title} · ${item.immediate ? 'Hoy' : 'Próximo cobro'}` : item.title,
        amount: item.immediate || item.nextContribution,
        caption: contributionLine(item),
      })),
    },
    secondary:
      urgent && plan.nextContribution > 0
        ? { label: payday, amount: plan.nextContribution }
        : undefined,
    footnote:
      [plan.estimated && 'Ciclo de cobro estimado.', setup].filter(Boolean).join(' ') || undefined,
  }
}
