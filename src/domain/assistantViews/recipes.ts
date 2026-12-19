import type { MetricDetail } from '../chat/query/types'
import type { ViewAnswerMap, ViewId } from './viewAnswerMap'

export type ViewRecipe<Id extends ViewId = ViewId> = {
  id: Id
  answerKind: ViewAnswerMap[Id]['kind']
  metricDetail?: MetricDetail['kind']
  description: string
  layout:
    | 'metric'
    | 'balance'
    | 'simulation'
    | 'netWorth'
    | 'rates'
    | 'income'
    | 'native'
    | 'compound'
}

function metric<K extends MetricDetail['kind']>(
  kind: K,
  description: string,
  layout: ViewRecipe['layout'] = 'metric',
) {
  return {
    id: `answer.metric.${kind}`,
    answerKind: 'metric',
    metricDetail: kind,
    description,
    layout,
  } as const
}

function native<K extends Exclude<ViewRecipe['answerKind'], 'metric'>>(
  kind: K,
  description: string,
) {
  return { id: `answer.${kind}`, answerKind: kind, description, layout: 'native' } as const
}

export const VIEW_RECIPES: { readonly [K in ViewId]: ViewRecipe<K> } = {
  'answer.compound': {
    id: 'answer.compound',
    answerKind: 'compound',
    layout: 'compound',
    description: 'Composición de cifras y detalles de varias consultas independientes.',
  },
  'answer.metric.generic': {
    id: 'answer.metric.generic',
    answerKind: 'metric',
    layout: 'metric',
    description: 'Métrica simple sin detalle de rendimientos, nómina, presupuesto o ahorro.',
  },
  'answer.metric.tool': metric('tool', 'Resultado de herramienta con filas de detalle.'),
  'answer.metric.vehicle': metric('vehicle', 'Gastos y provisión de Mi moto.'),
  'answer.metric.goals': metric('goals', 'Avance de metas de ahorro.'),
  'answer.metric.balance': metric('balance', 'Saldo total actual y por bolsillo.', 'balance'),
  'answer.metric.movements': metric('movements', 'Movimientos agrupados por período.'),
  'answer.metric.available': metric('available', 'Disponible seguro para gastar.'),
  'answer.metric.briefing': metric('briefing', 'Resumen de gasto del ciclo hasta hoy.'),
  'answer.metric.simulation': metric(
    'simulation',
    'Resultado de una simulación hipotética.',
    'simulation',
  ),
  'answer.metric.affordability': metric(
    'affordability',
    'Cuándo alcanza la liquidez para una compra manteniendo el piso.',
    'native',
  ),
  'answer.metric.net_worth': metric(
    'net_worth',
    'Patrimonio neto y radiografía financiera actual.',
    'netWorth',
  ),
  'answer.metric.rate_comparison': metric(
    'rate_comparison',
    'Comparación de tasas E.A. de deudas y bolsillos.',
    'rates',
  ),
  'answer.metric.income_split': metric(
    'income_split',
    'Distribución mensual del ingreso entre gastos, deudas y excedente.',
    'income',
  ),
  'answer.breakdown': native('breakdown', 'Desglose de gastos o ingresos por categoría.'),
  'answer.trend': native('trend', 'Tendencia mensual de gastos o ingresos.'),
  'answer.comparison': native('comparison', 'Comparación entre dos períodos.'),
  'answer.events': native('events', 'Movimientos pagados o próximos pagos.'),
  'answer.projection': native('projection', 'Proyección de saldo hasta una fecha.'),
  'answer.debts': native('debts', 'Deudas activas, saldos y próximas cuotas.'),
  'answer.receivables': native('receivables', 'Cuentas por cobrar pendientes.'),
  'answer.inbox': native('inbox', 'Mensajes o notificaciones pendientes de revisión.'),
  'answer.receipts': native('receipts', 'Comprobantes escaneados pendientes de revisión.'),
  'answer.clarify': native('clarify', 'Aclaración cuando faltan datos o no hay resultados.'),
}

export const VIEW_IDS = Object.keys(VIEW_RECIPES) as readonly ViewId[]
