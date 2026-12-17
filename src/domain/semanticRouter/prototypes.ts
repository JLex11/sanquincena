import type { QueryKind } from '../chat/query/types'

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

/**
 * Compact Spanish (Colombia) prototype catalog for cosine-similarity routing.
 * Prototypes are kept concise and mutually disjoint so E5 cosine margins stay clear.
 */
export const QUERY_PROTOTYPES: readonly QueryPrototype[] = [
  // breakdown
  { kind: 'breakdown', text: 'dónde estoy botando plata o gastando más' },
  { kind: 'breakdown', text: 'en qué se me está yendo el dinero por categoría' },
  { kind: 'breakdown', text: 'desglose y distribución de gastos por categoría' },
  // events
  { kind: 'events', text: 'lista detallada de compras y movimientos realizados' },
  { kind: 'events', text: 'historial completo de pagos y transacciones' },
  // trend
  { kind: 'trend', text: 'evolución y tendencia de gastos mes a mes en gráfica' },
  { kind: 'trend', text: 'cómo suben o bajan mis gastos a lo largo de los meses' },
  // projection
  { kind: 'projection', text: 'cómo voy a terminar el mes con mi saldo futuro' },
  { kind: 'projection', text: 'si me alcanza el dinero hasta el cierre del mes' },
  // safe_to_spend
  { kind: 'safe_to_spend', text: 'cuánto puedo gastar tranquilo sin descuadrarme' },
  { kind: 'safe_to_spend', text: 'dinero libre disponible para gastar sin tocar compromisos' },
  // balance
  { kind: 'balance', text: 'saldo total actual en mis cuentas y bolsillos' },
  { kind: 'balance', text: 'cuánto dinero tengo guardado en total' },
  // debts
  { kind: 'debts', text: 'cuotas tarjetas de crédito y préstamos que debo' },
  { kind: 'debts', text: 'total de deudas activas y saldos pendientes' },
  // receivables
  { kind: 'receivables', text: 'personas que me deben dinero y cuentas por cobrar' },
  { kind: 'receivables', text: 'préstamos que hice a otros y no me han pagado' },
  // upcoming
  { kind: 'upcoming', text: 'facturas recibos y obligaciones próximas por vencer' },
  { kind: 'upcoming', text: 'compromisos pendientes que debo pagar pronto' },
  // briefing
  { kind: 'briefing', text: 'resumen ejecutivo de cómo voy esta quincena o ciclo' },
  { kind: 'briefing', text: 'diagnóstico rápido de mi situación financiera actual' },
]

export const CATEGORY_PROTOTYPES: readonly CategoryPrototype[] = [
  {
    category: 'Comida',
    text: 'almuerzo desayuno cena restaurante domicilio rappi mercado supermercado café mecato panadería',
  },
  {
    category: 'Transporte',
    text: 'gasolina tanqueada mecánico taller moto carro pasaje bus transmilenio metro uber taxi peaje parqueadero',
  },
  {
    category: 'Vivienda',
    text: 'arriendo alquiler administración hipoteca apartamento casa mudanza arreglos del hogar',
  },
  {
    category: 'Servicios',
    text: 'recibo de luz energía agua gas natural internet wifi plan de celular recarga móvil teléfono',
  },
  {
    category: 'Salud',
    text: 'droguería farmacia medicamentos cita médica odontólogo exámenes laboratorio eps prepagada',
  },
  {
    category: 'Ocio',
    text: 'cine rumba fiesta bar concierto videojuegos netflix spotify suscripción entretenimiento paseo',
  },
  {
    category: 'Educacion',
    text: 'universidad matrícula curso libro diplomado clase academia útiles escolares',
  },
  {
    category: 'Ropa',
    text: 'ropa zapatos tenis camisa pantalón chaqueta tienda moda vestuario peluquería barbería',
  },
  {
    category: 'Mascotas',
    text: 'veterinario concentrado comida perro gato arena mascota vacuna peluquería canina',
  },
  {
    category: 'Familia',
    text: 'mamá papá hijos familia regalo ayuda familiar mesada colegio',
  },
  {
    category: 'Deudas',
    text: 'cuota tarjeta de crédito abono préstamo banco interés pago deuda',
  },
  {
    category: 'Ingresos',
    text: 'salario sueldo nómina quincena prima bonificación pago cliente honorarios venta',
  },
  {
    category: 'Ahorro',
    text: 'ahorro alcancía fondo de emergencia reserva meta inversión bolsillo remunerado',
  },
  {
    category: 'Variables',
    text: 'imprevisto compra varia diligencia papelería ferretería miscelánea otro gasto',
  },
]
