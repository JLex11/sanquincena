import type { QuerySource } from './compoundTypes'
import type { ViewId } from './viewAnswerMap'

export const BLOCK_SOURCES = {
  detailPicker: ['compound.details'],
  financialHero: [
    'metric.summary',
    'balance.selection',
    'netWorth.total',
    'income.monthly',
    'compound.hero',
  ],
  breakdownList: ['metric.rows', 'balance.pockets', 'income.rows', 'compound.rows'],
  metricGrid: ['metric.rows', 'netWorth.metrics', 'compound.metrics'],
  shareBar: ['balance.distribution', 'income.distribution'],
  pace: ['briefing.pace'],
  secondary: ['metric.secondary'],
  insight: ['metric.footnote', 'metric.caption', 'compound.notes'],
  actionGroup: ['metric.actions'],
  comparison: ['rates.rows', 'compound.comparison'],
  surplus: ['income.surplus'],
  specialized: ['answer.native'],
} as const

export type BlockType = keyof typeof BLOCK_SOURCES
export type PresentationBlock = {
  [K in BlockType]: {
    type: K
    source: (typeof BLOCK_SOURCES)[K][number]
    inputs?: readonly QuerySource[]
  }
}[BlockType]

export const COMPOUND_BLOCKS = [
  { type: 'financialHero', source: 'compound.hero' },
  { type: 'metricGrid', source: 'compound.metrics' },
  { type: 'comparison', source: 'compound.comparison' },
  { type: 'breakdownList', source: 'compound.rows' },
  { type: 'insight', source: 'compound.notes' },
  { type: 'detailPicker', source: 'compound.details' },
] as const satisfies readonly PresentationBlock[]

/** Semantic references only. The renderer reads the current answer or its local simulation. */
export const DATA_SOURCES = {
  'compound.hero': 'Cifra principal para la decisión del turno.',
  'compound.metrics': 'Cifras de contexto de varias consultas.',
  'compound.comparison': 'Importes comparables con una escala común.',
  'compound.rows': 'Filas de respaldo sin repetir los totales.',
  'compound.notes': 'Aclaraciones, condiciones y resultados sin importe.',
  'compound.details': 'Selector de detalles y simulaciones locales.',
  'metric.summary': 'Importe principal y contexto de la consulta.',
  'metric.rows': 'Filas de importes con sus etiquetas y notas.',
  'metric.secondary': 'Importe complementario y alcance.',
  'metric.footnote': 'Nota sobre el cálculo o sus exclusiones.',
  'metric.caption': 'Explicación de la respuesta financiera.',
  'metric.actions': 'Sugerencias y acceso al detalle habilitados por la sesión.',
  'balance.selection': 'Suma de los bolsillos incluidos en la selección local.',
  'balance.pockets': 'Bolsillos y controles de selección.',
  'balance.distribution': 'Participación de cada bolsillo incluido.',
  'netWorth.total': 'Patrimonio con la selección local de cuentas por cobrar.',
  'netWorth.metrics': 'Disponible, deudas, cuentas por cobrar e ingreso mensual.',
  'income.monthly': 'Ingreso mensual de referencia.',
  'income.distribution': 'Distribución porcentual del escenario seleccionado.',
  'income.rows': 'Gastos, cuotas y excedente con simulación de cuotas.',
  'income.surplus': 'Excedente potencial sin cuotas de deudas.',
  'briefing.pace': 'Ritmo de gasto, pagos pendientes y estado del ciclo.',
  'rates.rows': 'Tasas efectivas anuales por deuda o bolsillo.',
  'answer.native': 'Vista especializada que mantiene sus propios controles.',
} satisfies Record<PresentationBlock['source'], string>

export interface PresentationSpec {
  version: 1
  view: ViewId
  blocks: readonly PresentationBlock[]
}
