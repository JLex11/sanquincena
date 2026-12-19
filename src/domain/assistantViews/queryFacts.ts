import type { QueryScope, SingleChatAnswer } from '../chat/query/types'
import { formatCOP, formatSpanishDate } from '../format'
import type { CompoundValue, QueryFacts } from './compoundTypes'

function value(label: string, amount: number, caption?: string): CompoundValue {
  return {
    label,
    amount,
    ...(caption ? { caption } : {}),
    ...(amount < 0 ? { tone: 'negative' } : {}),
  }
}

function context(...parts: (string | undefined)[]): string {
  return [...new Set(parts.filter(Boolean))].join(' · ')
}

function date(iso: string) {
  return formatSpanishDate(iso, 'short')
}

function scopeLabel(scope?: QueryScope) {
  if (!scope) return undefined
  return scope === 'registered' ? 'Registrado' : 'Pagado'
}

function metricFacts(answer: Extract<SingleChatAnswer, { kind: 'metric' }>): QueryFacts {
  const { detail, title, amount, caption, overline, secondary, filter } = answer
  const rows =
    detail && 'rows' in detail && detail.kind !== 'rate_comparison'
      ? detail.rows.map((row) => value(row.label, row.amount, row.caption))
      : []
  const common = {
    rows,
    hasDetail: rows.length > 0,
    ...(secondary
      ? { secondary: value(secondary.label, secondary.amount, secondary.caption) }
      : {}),
  }
  switch (detail?.kind) {
    case 'balance':
      return {
        ...common,
        label: 'bolsillos',
        primary: value(
          'Saldo actual',
          amount,
          filter.pocketId ? rows[0]?.label : rows.length ? overline : caption,
        ),
      }
    case 'available':
      return {
        ...common,
        label: 'disponible',
        primary: value(
          amount < 0 ? 'Faltante' : title,
          amount,
          caption || (detail.untilISO && `Hasta el ${date(detail.untilISO)}`),
        ),
      }
    case 'briefing':
      return {
        label: 'resumen',
        primary: value('Gastado', detail.spent, context(overline, detail.status)),
        secondary: value(amount < 0 ? 'Faltante' : 'Disponible para gastar', amount),
        rows: [
          value('Pagos pendientes', detail.pendingTotal, 'Antes del corte'),
          ...(detail.expected > 0 ? [value('Gasto esperado', detail.expected, 'Hasta hoy')] : []),
          ...(secondary ? [secondary] : []),
        ],
        ...(detail.closingNote ? { note: { label: 'Cierre', text: detail.closingNote } } : {}),
        hasDetail: true,
      }
    case 'simulation':
      return {
        ...common,
        label: 'simulación',
        primary: value(
          amount < 0 ? 'Faltante simulado' : 'Disponible simulado',
          amount,
          context(detail.scenario, detail.params?.periodLabel),
        ),
        rows: detail.params ? [value('Disponible antes', detail.params.availableBefore)] : [],
        note: { label: 'Simulación', text: detail.explanation },
        hasDetail: !!detail.params,
      }
    case 'affordability':
      return {
        label: 'plan de compra',
        primary: value(detail.itemLabel ?? 'Compra simulada', detail.targetAmount, caption),
        secondary: value('Saldo mínimo', detail.baseFloor),
        rows: detail.months.map((month) =>
          value('Saldo sin la compra', month.closingBalance, month.label),
        ),
        hasDetail: detail.months.length > 0,
      }
    case 'net_worth':
      return {
        label: 'patrimonio',
        primary: value('Patrimonio neto', amount, 'Hoy'),
        rows: [
          value('Saldo actual', detail.availableTotal),
          value('Por cobrar', detail.receivablesTotal),
          value('Deudas', detail.debtsTotal),
          value('Ingreso mensual', detail.monthlyIncome),
        ],
        note: { label: 'Patrimonio', text: caption },
        hasDetail: true,
      }
    case 'rate_comparison':
      // This metric's amount holds basis points, not COP.
      return {
        label: 'tasas',
        rows: [],
        note: { label: overline, text: caption },
        hasDetail: detail.rows.length > 0,
      }
    case 'income_split':
      return {
        label: 'distribución del ingreso',
        primary: value('Ingreso mensual', detail.monthlyIncome, context(overline, caption)),
        secondary: value('Libre al mes', detail.surplus),
        rows: [
          value('Gastos recurrentes', detail.recurringExpenses, 'Al mes'),
          value('Cuotas de deudas', detail.debtPayments, 'Al mes'),
          value('Libre sin deudas', detail.surplusWithoutDebts, 'Al mes'),
        ],
        hasDetail: true,
      }
    case 'movements':
      return {
        ...common,
        label: 'movimientos',
        primary: value(
          title,
          amount,
          context(filter.category, detail.periodLabel, scopeLabel(answer.scope ?? filter.scope)),
        ),
      }
    case 'tool':
    case 'goals':
    case 'vehicle':
      return {
        ...common,
        label:
          detail.kind === 'goals' ? 'metas' : detail.kind === 'vehicle' ? 'Mi moto' : 'detalle',
        hasDetail: common.hasDetail || !!secondary,
        primary: value(title, amount, context(overline, caption)),
      }
    case undefined: {
      const period =
        answer.scope === 'all' && filter.period
          ? context(
              `${date(filter.period.startISO)} – ${date(filter.period.endISO)}`,
              scopeLabel(answer.scope),
            )
          : overline
      return {
        ...common,
        label: 'detalle',
        hasDetail: !!secondary,
        primary: value(title, amount, context(filter.category, period, caption)),
      }
    }
  }
}

function factsFor(answer: SingleChatAnswer): QueryFacts {
  switch (answer.kind) {
    case 'metric':
      return metricFacts(answer)
    case 'clarify':
      return {
        label: 'aclaración',
        rows: [],
        note: { label: answer.title, text: answer.body },
        hasDetail: false,
      }
    case 'inbox':
    case 'receipts':
      return {
        label: answer.kind === 'inbox' ? 'bandeja' : 'comprobantes',
        rows: [],
        note: {
          label: answer.title,
          text: context(
            answer.caption,
            answer.items.some((item) => item.possibleDuplicate) ? 'Posible duplicado' : undefined,
          ),
        },
        hasDetail: answer.items.length > 0,
      }
    case 'debts': {
      const next = answer.nextPayment
      return {
        label: 'deudas',
        primary: value('Deudas', answer.total, answer.caption),
        ...(next
          ? {
              secondary: value(
                'Próxima cuota',
                next.amount,
                context(next.debtName, date(next.dateISO)),
              ),
            }
          : {}),
        rows: answer.rows.map((row) =>
          value(row.name, row.balance, `Cuota ${formatCOP(row.monthlyPayment)}`),
        ),
        hasDetail: answer.rows.length > 0,
      }
    }
    case 'receivables':
      return {
        label: 'cuentas por cobrar',
        primary: value('Por cobrar', answer.total, answer.caption),
        rows: answer.rows.map((row) =>
          value(row.debtor, row.amount, context(row.title, date(row.expectedDateISO))),
        ),
        hasDetail: answer.rows.length > 0,
      }
    case 'projection':
      return {
        label: 'proyección',
        primary: value(
          'Saldo proyectado',
          answer.endBalance,
          answer.caption || date(answer.endDateISO),
        ),
        secondary: value('Saldo más bajo', answer.lowest.total, date(answer.lowest.dateISO)),
        rows: answer.floor !== undefined ? [value('Piso de liquidez', answer.floor)] : [],
        ...(answer.breaches > 0
          ? { note: { label: 'Proyección', text: 'El saldo bajaría del piso de liquidez.' } }
          : {}),
        hasDetail: answer.points.length > 0,
      }
    case 'events': {
      const { period } = answer.filter
      const range =
        answer.periodLabel ??
        (period ? `${date(period.startISO)} – ${date(period.endISO)}` : undefined)
      const caption = context(
        answer.filter.category,
        range,
        scopeLabel(answer.scope ?? answer.filter.scope),
      )
      const rows = answer.events
        .filter((event) => !event.unknownAmount)
        .map((event) =>
          value(
            event.title,
            event.kind === 'expense' ? -Math.abs(event.amount) : Math.abs(event.amount),
            context(
              date(event.dateISO),
              event.estimatedDate ? 'Fecha estimada' : undefined,
              event.overdue ? 'Atrasado' : event.recordStatus === 'paid' ? 'Pagado' : 'Pendiente',
            ),
          ),
        )
      const warning = answer.events.some((event) => event.unknownAmount)
        ? 'Hay movimientos sin monto conocido.'
        : undefined
      const note = context(
        answer.total === undefined ? caption || 'Sin total disponible.' : undefined,
        warning,
        answer.events.some((event) => event.overdue) ? 'Hay movimientos atrasados.' : undefined,
      )
      return {
        label: 'movimientos',
        ...(answer.total !== undefined
          ? { primary: value(answer.title, answer.total, caption) }
          : {}),
        rows,
        ...(note ? { note: { label: answer.title, text: note } } : {}),
        hasDetail: answer.events.length > 0,
      }
    }
    case 'breakdown': {
      const { secondary } = answer
      const label =
        answer.rows[0]?.filter.kind === 'income' || secondary?.rows[0]?.filter.kind === 'income'
          ? 'Ingresos'
          : 'Gastos'
      const scope = scopeLabel(answer.scope)
      return {
        label: 'categorías',
        primary: value(label, answer.total, context(scope, answer.caption)),
        ...(secondary
          ? {
              secondary: value(
                secondary.scope === 'paid' ? 'Pagado' : 'Registrado',
                secondary.total,
                secondary.caption,
              ),
            }
          : {}),
        rows: [
          ...answer.rows.map((row) => value(row.label, row.amount, scope)),
          ...(secondary?.rows.map((row) =>
            value(row.label, row.amount, scopeLabel(secondary.scope)),
          ) ?? []),
        ],
        hasDetail: true,
      }
    }
    case 'comparison':
      return {
        label: 'comparación',
        primary: value(
          answer.title,
          answer.current.amount,
          context(answer.current.label, scopeLabel(answer.scope)),
        ),
        secondary: value(
          'Comparativo',
          answer.previous.amount,
          context(answer.previous.label, scopeLabel(answer.scope)),
        ),
        rows: [value('Diferencia', answer.delta, answer.overline)],
        hasDetail: true,
      }
    case 'trend': {
      const rows = answer.months.flatMap((month) => [
        ...(answer.filter.kind !== 'income' ? [value('Gastos', month.expense, month.label)] : []),
        ...(answer.filter.kind !== 'expense' ? [value('Ingresos', month.income, month.label)] : []),
      ])
      return {
        label: 'tendencia',
        rows,
        note: { label: answer.title, text: answer.caption },
        hasDetail: rows.length > 0,
      }
    }
  }
}

export function queryFacts(answer: SingleChatAnswer): QueryFacts {
  const facts = factsFor(answer)
  if ('footnote' in answer && answer.footnote) {
    facts.note = {
      label: facts.note?.label ?? answer.title,
      text: context(facts.note?.text, answer.footnote),
    }
  }
  return facts
}
