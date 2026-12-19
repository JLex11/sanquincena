import type { ChatAnswer, MetricDetail } from '../chat/query/types'
import type { ViewId } from './viewAnswerMap'

export interface ViewRecipe<Id extends ViewId = ViewId> {
  id: Id
  answerKind: ChatAnswer['kind']
  metricDetail?: MetricDetail['kind']
  description: string
}

export const VIEW_IDS: readonly ViewId[] = [
  'answer.metric.generic',
  'answer.metric.tool',
  'answer.metric.vehicle',
  'answer.metric.goals',
  'answer.metric.balance',
  'answer.metric.movements',
  'answer.metric.available',
  'answer.metric.briefing',
  'answer.metric.simulation',
  'answer.metric.affordability',
  'answer.metric.net_worth',
  'answer.metric.rate_comparison',
  'answer.metric.income_split',
  'answer.breakdown',
  'answer.trend',
  'answer.comparison',
  'answer.events',
  'answer.projection',
  'answer.debts',
  'answer.receivables',
  'answer.inbox',
  'answer.receipts',
  'answer.clarify',
]

export const VIEW_RECIPES: { readonly [K in ViewId]: ViewRecipe<K> } = {
  'answer.metric.generic': {
    id: 'answer.metric.generic',
    answerKind: 'metric',
    description: 'Métrica simple sin detalle: rendimientos, nómina, presupuesto o ahorro.',
  },
  'answer.metric.tool': {
    id: 'answer.metric.tool',
    answerKind: 'metric',
    metricDetail: 'tool',
    description: 'Respuesta de herramienta con filas de detalle.',
  },
  'answer.metric.vehicle': {
    id: 'answer.metric.vehicle',
    answerKind: 'metric',
    metricDetail: 'vehicle',
    description: 'Resumen de gastos y provisión de Mi moto.',
  },
  'answer.metric.goals': {
    id: 'answer.metric.goals',
    answerKind: 'metric',
    metricDetail: 'goals',
    description: 'Avance de metas de ahorro.',
  },
  'answer.metric.balance': {
    id: 'answer.metric.balance',
    answerKind: 'metric',
    metricDetail: 'balance',
    description: 'Saldo total actual y por bolsillo.',
  },
  'answer.metric.movements': {
    id: 'answer.metric.movements',
    answerKind: 'metric',
    metricDetail: 'movements',
    description: 'Métrica agrupada de movimientos con período.',
  },
  'answer.metric.available': {
    id: 'answer.metric.available',
    answerKind: 'metric',
    metricDetail: 'available',
    description: 'Disponible seguro para gastar.',
  },
  'answer.metric.briefing': {
    id: 'answer.metric.briefing',
    answerKind: 'metric',
    metricDetail: 'briefing',
    description: 'Resumen de gasto del ciclo hasta hoy.',
  },
  'answer.metric.simulation': {
    id: 'answer.metric.simulation',
    answerKind: 'metric',
    metricDetail: 'simulation',
    description: 'Resultado de una simulación hipotética.',
  },
  'answer.metric.affordability': {
    id: 'answer.metric.affordability',
    answerKind: 'metric',
    metricDetail: 'affordability',
    description: 'Cuándo alcanza la liquidez para una compra manteniendo el piso.',
  },
  'answer.metric.net_worth': {
    id: 'answer.metric.net_worth',
    answerKind: 'metric',
    metricDetail: 'net_worth',
    description: 'Patrimonio neto y radiografía financiera actual.',
  },
  'answer.metric.rate_comparison': {
    id: 'answer.metric.rate_comparison',
    answerKind: 'metric',
    metricDetail: 'rate_comparison',
    description: 'Comparación de tasas E.A. entre deudas y bolsillos remunerados.',
  },
  'answer.metric.income_split': {
    id: 'answer.metric.income_split',
    answerKind: 'metric',
    metricDetail: 'income_split',
    description: 'Distribución mensual del ingreso entre gastos, deudas y excedente.',
  },
  'answer.breakdown': {
    id: 'answer.breakdown',
    answerKind: 'breakdown',
    description: 'Desglose de gastos o ingresos por categoría.',
  },
  'answer.trend': {
    id: 'answer.trend',
    answerKind: 'trend',
    description: 'Tendencia mensual de gastos o ingresos en gráfica.',
  },
  'answer.comparison': {
    id: 'answer.comparison',
    answerKind: 'comparison',
    description: 'Comparación entre período actual y anterior.',
  },
  'answer.events': {
    id: 'answer.events',
    answerKind: 'events',
    description: 'Lista de movimientos pagados o próximos pagos.',
  },
  'answer.projection': {
    id: 'answer.projection',
    answerKind: 'projection',
    description: 'Proyección de saldo hasta una fecha.',
  },
  'answer.debts': {
    id: 'answer.debts',
    answerKind: 'debts',
    description: 'Deudas activas, saldos y próximas cuotas.',
  },
  'answer.receivables': {
    id: 'answer.receivables',
    answerKind: 'receivables',
    description: 'Cuentas por cobrar pendientes.',
  },
  'answer.inbox': {
    id: 'answer.inbox',
    answerKind: 'inbox',
    description: 'Mensajes o notificaciones pendientes de revisión.',
  },
  'answer.receipts': {
    id: 'answer.receipts',
    answerKind: 'receipts',
    description: 'Comprobantes escaneados pendientes de revisión.',
  },
  'answer.clarify': {
    id: 'answer.clarify',
    answerKind: 'clarify',
    description: 'Aclaración cuando faltan datos o no hay resultados.',
  },
}
