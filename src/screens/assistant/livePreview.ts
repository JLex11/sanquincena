import type {
  MetricAnswerData,
  MetricAnswerOf,
  ViewAnswerMap,
  ViewId,
} from '../../domain/assistantViews'
import { composeCompound, resolveAnswerView } from '../../domain/assistantViews'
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

function secondaryLine(secondary: NonNullable<MetricAnswerData['secondary']>): string {
  return [secondary.label, formatCOP(secondary.amount), secondary.caption]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

type LivePreviewRenderer<K extends ViewId> = (answer: ViewAnswerMap[K]) => LivePreviewModel | null

type LivePreviewRegistry = {
  readonly [K in ViewId]: LivePreviewRenderer<K>
}

const metricPreview = (answer: MetricAnswerData): LivePreviewModel => ({
  title: answer.title,
  overline: answer.overline,
  amount: answer.amount,
  caption: answer.caption,
  ...(answer.secondary ? { secondary: secondaryLine(answer.secondary) } : {}),
  ...(answer.scope ? { scope: answer.scope } : {}),
})

const availablePreview = (answer: MetricAnswerOf<'available'>): LivePreviewModel => ({
  ...metricPreview(answer),
  amount: Math.abs(answer.amount),
})

const simulationPreview = (answer: MetricAnswerOf<'simulation'>): LivePreviewModel => ({
  ...metricPreview(answer),
  title: answer.detail.scenario,
})

const briefingPreview = (answer: MetricAnswerOf<'briefing'>): LivePreviewModel => ({
  title: 'Gasto del ciclo',
  overline: answer.overline,
  amount: answer.detail.spent,
  caption: `Disponible ${formatCOP(answer.amount)}`,
})

const LIVE_PREVIEW_REGISTRY: LivePreviewRegistry = {
  'answer.compound': (answer) => {
    const { model } = composeCompound(answer)
    return {
      title: model.title,
      overline: plural(answer.answers.length, 'consulta', 'consultas'),
      ...(model.hero
        ? { amount: model.hero.amount, caption: model.hero.label }
        : { caption: answer.answers.map((section) => section.title).join(' · ') }),
    }
  },
  'answer.metric.generic': metricPreview,
  'answer.metric.tool': metricPreview,
  'answer.metric.vehicle': metricPreview,
  'answer.metric.goals': metricPreview,
  'answer.metric.balance': metricPreview,
  'answer.metric.movements': metricPreview,
  'answer.metric.available': availablePreview,
  'answer.metric.briefing': briefingPreview,
  'answer.metric.simulation': simulationPreview,
  'answer.metric.affordability': metricPreview,
  'answer.metric.net_worth': metricPreview,
  'answer.metric.rate_comparison': (answer) => ({
    title: answer.title,
    overline: answer.overline,
    caption: answer.caption,
  }),
  'answer.metric.income_split': metricPreview,
  'answer.breakdown': (answer) => ({
    title: answer.title,
    overline: answer.caption.trim() || 'Desglose',
    amount: answer.total,
    caption: plural(answer.rows.length, 'categoría', 'categorías'),
    scope: answer.scope,
  }),
  'answer.trend': (answer) => ({
    title:
      answer.filter.kind === 'income'
        ? 'Tendencia de ingresos'
        : answer.filter.kind === 'expense'
          ? 'Tendencia de gastos'
          : answer.title,
    overline: answer.caption,
    caption: plural(answer.months.length, 'mes', 'meses'),
    scope: answer.scope,
  }),
  'answer.events': (answer) => ({
    title: answer.title,
    overline: plural(answer.events.length, 'movimiento', 'movimientos'),
    ...(answer.total !== undefined ? { amount: answer.total } : {}),
    ...(answer.hasMore ? { caption: 'Hay más movimientos' } : {}),
    ...(answer.scope ? { scope: answer.scope } : {}),
  }),
  'answer.debts': (answer) => ({
    title: answer.title,
    overline: answer.caption,
    amount: answer.total,
    caption: plural(answer.rows.length, 'deuda', 'deudas'),
  }),
  'answer.receivables': (answer) => ({
    title: answer.title,
    overline: answer.caption,
    amount: answer.total,
    caption: plural(answer.rows.length, 'cuenta por cobrar', 'cuentas por cobrar'),
  }),
  'answer.inbox': (answer) => ({
    title: answer.title,
    overline: answer.caption,
    caption: plural(answer.total, 'mensaje', 'mensajes'),
  }),
  'answer.receipts': (answer) => ({
    title: answer.title,
    overline: answer.caption,
    caption: plural(answer.total, 'comprobante', 'comprobantes'),
  }),
  'answer.projection': (answer) => ({
    title: answer.title,
    overline: answer.caption,
    amount: answer.endBalance,
    caption: `Saldo al ${formatSpanishDate(answer.endDateISO, 'medium')}`,
  }),
  'answer.comparison': (answer) => ({
    title: answer.title,
    overline: answer.overline,
    caption:
      answer.direction === 'equal'
        ? comparisonDeltaLabel(answer)
        : `${comparisonDeltaLabel(answer)} · ${comparisonPercentLabel(answer)}`,
    scope: answer.scope,
  }),
  'answer.clarify': () => null,
}

function previewForView<K extends ViewId>(
  id: K,
  answer: ViewAnswerMap[K],
): LivePreviewModel | null {
  return LIVE_PREVIEW_REGISTRY[id](answer)
}

export function livePreviewModel(answer: ChatAnswer): LivePreviewModel | null {
  const view = resolveAnswerView(answer)
  return previewForView(view.id, view.answer)
}

function isAvailableMetric(answer: ChatAnswer): boolean {
  return answer.kind === 'metric' && answer.detail?.kind === 'available'
}

function showsRespondButton(props: { answer: ChatAnswer; onRespond?: () => void }): boolean {
  return (
    Boolean(props.onRespond) &&
    (props.answer.kind === 'comparison' || props.answer.kind === 'trend')
  )
}

export function areLivePreviewPropsEqual(
  prev: { answer: ChatAnswer; onRespond?: () => void },
  next: { answer: ChatAnswer; onRespond?: () => void },
): boolean {
  const prevModel = livePreviewModel(prev.answer)
  const nextModel = livePreviewModel(next.answer)
  if (prevModel === null && nextModel === null) return true
  if (prevModel === null || nextModel === null) return false

  if (
    prevModel.title !== nextModel.title ||
    prevModel.overline !== nextModel.overline ||
    prevModel.amount !== nextModel.amount ||
    prevModel.caption !== nextModel.caption ||
    prevModel.secondary !== nextModel.secondary ||
    prevModel.scope !== nextModel.scope
  ) {
    return false
  }

  if (isAvailableMetric(prev.answer) !== isAvailableMetric(next.answer)) {
    return false
  }

  const prevShowRespond = showsRespondButton(prev)
  const nextShowRespond = showsRespondButton(next)
  if (prevShowRespond !== nextShowRespond) return false
  if (prevShowRespond && prev.onRespond !== next.onRespond) return false

  return true
}
