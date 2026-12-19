import type { QueryDirection, QueryKind, QuerySpec } from '../chat/query/types'
import type { ChatIntent } from '../chat/types'

export type SemanticQueryKind = Extract<
  QueryKind,
  | 'breakdown'
  | 'events'
  | 'trend'
  | 'projection'
  | 'safe_to_spend'
  | 'balance'
  | 'debts'
  | 'receivables'
  | 'upcoming'
  | 'briefing'
>

export interface QueryPrototype {
  kind: SemanticQueryKind
  text: string
}

export interface CategoryPrototype {
  category: string
  text: string
}

/** Fields baked into the QuerySpec from the route catalog before runtime period/pocket/category resolution. */
export type QuerySpecSeed = Partial<Omit<QuerySpec, 'kind'>>

export type QueryPeriodPolicy = 'none' | 'parse'

export interface QueryRoute {
  kind: SemanticQueryKind
  /** Prototype passages embedded for this route. Order/text are model-frozen (see prototypeOrder.test.ts). */
  texts: readonly string[]
  seed: QuerySpecSeed
  parsedIntent: ChatIntent
  defaultDirection: QueryDirection
  periodPolicy: QueryPeriodPolicy
  movementKindApplies: boolean
}

export interface CategoryRoute {
  category: string
  /** Prototype passages embedded for this category. Order/text are model-frozen (see prototypeOrder.test.ts). */
  texts: readonly string[]
}

/**
 * Single routing catalog for E5 semantic query/category matching.
 * Prototype order and text are model-frozen: reordering or rewriting them
 * changes embeddings/ties and requires a router evaluation, not a cosmetic edit.
 * Covered by __tests__/prototypeOrder.test.ts.
 */
export const QUERY_ROUTES: readonly QueryRoute[] = [
  {
    kind: 'breakdown',
    texts: [
      'dónde estoy botando plata o gastando más',
      'en qué se me está yendo el dinero por categoría',
      'desglose y distribución de gastos por categoría',
    ],
    seed: { grouping: 'category', scope: 'paid' },
    parsedIntent: 'query_movements',
    defaultDirection: 'current',
    periodPolicy: 'parse',
    movementKindApplies: true,
  },
  {
    kind: 'events',
    texts: [
      'lista detallada de compras y movimientos realizados',
      'historial completo de pagos y transacciones',
    ],
    seed: { grouping: 'none', scope: 'paid' },
    parsedIntent: 'query_movements',
    defaultDirection: 'current',
    periodPolicy: 'parse',
    movementKindApplies: true,
  },
  {
    kind: 'trend',
    texts: [
      'evolución y tendencia de gastos mes a mes en gráfica',
      'cómo suben o bajan mis gastos a lo largo de los meses',
    ],
    seed: { grouping: 'month', scope: 'paid' },
    parsedIntent: 'query_movements',
    defaultDirection: 'current',
    periodPolicy: 'parse',
    movementKindApplies: true,
  },
  {
    kind: 'projection',
    texts: [
      'cómo voy a terminar el mes con mi saldo futuro',
      'si me alcanza el dinero hasta el cierre del mes',
    ],
    seed: {},
    parsedIntent: 'query_projection',
    defaultDirection: 'future',
    periodPolicy: 'parse',
    movementKindApplies: false,
  },
  {
    kind: 'safe_to_spend',
    texts: [
      'cuánto puedo gastar tranquilo sin descuadrarme',
      'dinero libre disponible para gastar sin tocar compromisos',
    ],
    seed: {},
    parsedIntent: 'query_balance',
    defaultDirection: 'current',
    periodPolicy: 'none',
    movementKindApplies: false,
  },
  {
    kind: 'balance',
    texts: [
      'saldo total actual en mis cuentas y bolsillos',
      'cuánto dinero tengo guardado en total',
    ],
    seed: {},
    parsedIntent: 'query_balance',
    defaultDirection: 'current',
    periodPolicy: 'none',
    movementKindApplies: false,
  },
  {
    kind: 'debts',
    texts: [
      'cuotas tarjetas de crédito y préstamos que debo',
      'total de deudas activas y saldos pendientes',
    ],
    seed: {},
    parsedIntent: 'query_debts',
    defaultDirection: 'current',
    periodPolicy: 'none',
    movementKindApplies: false,
  },
  {
    kind: 'receivables',
    texts: [
      'personas que me deben dinero y cuentas por cobrar',
      'préstamos que hice a otros y no me han pagado',
    ],
    seed: {},
    parsedIntent: 'query_receivables',
    defaultDirection: 'current',
    periodPolicy: 'none',
    movementKindApplies: false,
  },
  {
    kind: 'upcoming',
    texts: [
      'facturas recibos y obligaciones próximas por vencer',
      'compromisos pendientes que debo pagar pronto',
    ],
    seed: { scope: 'registered' },
    parsedIntent: 'query_upcoming',
    defaultDirection: 'future',
    periodPolicy: 'parse',
    movementKindApplies: true,
  },
  {
    kind: 'briefing',
    texts: [
      'resumen ejecutivo de cómo voy esta quincena o ciclo',
      'diagnóstico rápido de mi situación financiera actual',
    ],
    seed: {},
    parsedIntent: 'query_projection',
    defaultDirection: 'current',
    periodPolicy: 'parse',
    movementKindApplies: false,
  },
]

/**
 * Category prototype catalog. Order/text are model-frozen (see prototypeOrder.test.ts).
 */
export const CATEGORY_ROUTES: readonly CategoryRoute[] = [
  {
    category: 'Comida',
    texts: [
      'almuerzo desayuno cena restaurante domicilio rappi mercado supermercado café mecato panadería',
    ],
  },
  {
    category: 'Transporte',
    texts: [
      'gasolina tanqueada mecánico taller moto carro pasaje bus transmilenio metro uber taxi peaje parqueadero',
    ],
  },
  {
    category: 'Vivienda',
    texts: [
      'arriendo alquiler administración hipoteca apartamento casa mudanza arreglos del hogar',
    ],
  },
  {
    category: 'Servicios',
    texts: [
      'recibo de luz energía agua gas natural internet wifi plan de celular recarga móvil teléfono',
    ],
  },
  {
    category: 'Salud',
    texts: [
      'droguería farmacia medicamentos cita médica odontólogo exámenes laboratorio eps prepagada',
    ],
  },
  {
    category: 'Ocio',
    texts: [
      'cine rumba fiesta bar concierto videojuegos netflix spotify suscripción entretenimiento paseo',
    ],
  },
  {
    category: 'Educacion',
    texts: ['universidad matrícula curso libro diplomado clase academia útiles escolares'],
  },
  {
    category: 'Ropa',
    texts: [
      'ropa zapatos tenis camisa pantalón chaqueta tienda moda vestuario peluquería barbería',
    ],
  },
  {
    category: 'Mascotas',
    texts: ['veterinario concentrado comida perro gato arena mascota vacuna peluquería canina'],
  },
  {
    category: 'Familia',
    texts: ['mamá papá hijos familia regalo ayuda familiar mesada colegio'],
  },
  {
    category: 'Deudas',
    texts: ['cuota tarjeta de crédito abono préstamo banco interés pago deuda'],
  },
  {
    category: 'Ingresos',
    texts: ['salario sueldo nómina quincena prima bonificación pago cliente honorarios venta'],
  },
  {
    category: 'Ahorro',
    texts: ['ahorro alcancía fondo de emergencia reserva meta inversión bolsillo remunerado'],
  },
  {
    category: 'Variables',
    texts: ['imprevisto compra varia diligencia papelería ferretería miscelánea otro gasto'],
  },
]

/** Flattened query prototype passages, derived from QUERY_ROUTES in catalog order. */
export const QUERY_PROTOTYPES: readonly QueryPrototype[] = QUERY_ROUTES.flatMap((route) =>
  route.texts.map((text) => ({ kind: route.kind, text })),
)

/** Flattened category prototype passages, derived from CATEGORY_ROUTES in catalog order. */
export const CATEGORY_PROTOTYPES: readonly CategoryPrototype[] = CATEGORY_ROUTES.flatMap((route) =>
  route.texts.map((text) => ({ category: route.category, text })),
)
