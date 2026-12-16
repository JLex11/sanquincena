import type { ChatAnswer, QueryScope } from '../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { comparisonDeltaLabel, comparisonPercentLabel } from './components/answer/answerLabels'

/**
 * Compact, read-only summary of a live answer. The live preview only shows
 * what already lives in the answer; it never builds a new query or recalculates
 * money. Only clarifications keep the interactive card in the dock.
 */
export interface LivePreviewModel {
  title: string
  overline: string
  amount?: number
  caption?: string
  secondary?: string
  scope?: QueryScope
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

function secondaryLine(
  secondary: NonNullable<Extract<ChatAnswer, { kind: 'metric' }>['secondary']>,
): string {
  return [secondary.label, formatCOP(secondary.amount), secondary.caption]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

export function livePreviewModel(answer: ChatAnswer): LivePreviewModel | null {
  switch (answer.kind) {
    case 'metric':
      if (answer.detail?.kind === 'briefing') {
        return {
          title: 'Gasto del ciclo',
          overline: answer.overline,
          amount: answer.detail.spent,
          caption: `Disponible ${formatCOP(answer.amount)}`,
        }
      }
      return {
        title: answer.detail?.kind === 'simulation' ? answer.detail.scenario : answer.title,
        overline: answer.overline,
        amount: answer.detail?.kind === 'available' ? Math.abs(answer.amount) : answer.amount,
        caption: answer.caption,
        ...(answer.secondary ? { secondary: secondaryLine(answer.secondary) } : {}),
        ...(answer.scope ? { scope: answer.scope } : {}),
      }
    case 'breakdown':
      return {
        title: answer.title,
        overline: answer.caption.trim() || 'Desglose',
        amount: answer.total,
        caption: plural(answer.rows.length, 'categoría', 'categorías'),
        scope: answer.scope,
      }
    case 'trend':
      return {
        title:
          answer.filter.kind === 'income'
            ? 'Tendencia de ingresos'
            : answer.filter.kind === 'expense'
              ? 'Tendencia de gastos'
              : answer.title,
        overline: answer.caption,
        caption: plural(answer.months.length, 'mes', 'meses'),
        scope: answer.scope,
      }
    case 'events':
      return {
        title: answer.title,
        overline: plural(answer.events.length, 'movimiento', 'movimientos'),
        ...(answer.total !== undefined ? { amount: answer.total } : {}),
        ...(answer.hasMore ? { caption: 'Hay más movimientos' } : {}),
        ...(answer.scope ? { scope: answer.scope } : {}),
      }
    case 'debts':
      return {
        title: answer.title,
        overline: answer.caption,
        amount: answer.total,
        caption: plural(answer.rows.length, 'deuda', 'deudas'),
      }
    case 'receivables':
      return {
        title: answer.title,
        overline: answer.caption,
        amount: answer.total,
        caption: plural(answer.rows.length, 'cuenta por cobrar', 'cuentas por cobrar'),
      }
    case 'inbox':
      return {
        title: answer.title,
        overline: answer.caption,
        caption: plural(answer.total, 'mensaje', 'mensajes'),
      }
    case 'receipts':
      return {
        title: answer.title,
        overline: answer.caption,
        caption: plural(answer.total, 'comprobante', 'comprobantes'),
      }
    case 'projection':
      return {
        title: answer.title,
        overline: answer.caption,
        amount: answer.endBalance,
        caption: `Saldo al ${formatSpanishDate(answer.endDateISO, 'medium')}`,
      }
    case 'comparison':
      return {
        title: answer.title,
        overline: answer.overline,
        caption:
          answer.direction === 'equal'
            ? comparisonDeltaLabel(answer)
            : `${comparisonDeltaLabel(answer)} · ${comparisonPercentLabel(answer)}`,
        scope: answer.scope,
      }
    case 'clarify':
      return null
  }
}
