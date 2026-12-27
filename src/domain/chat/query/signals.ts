import type { AmountEntity } from '../types'

/**
 * Shared query marker catalogs used by both `intent.ts` and `parseQuery.ts`
 * so intent classification and query parsing cannot drift apart.
 */

export const LARGEST_EXPENSE_MARKERS = [
  'gasto mas grande',
  'mayor gasto',
  'compra mas grande',
  'mayor compra',
  'gasto mas costoso',
  'compra mas costosa',
  'gasto mas alto',
  'lo mas caro',
  'que fue lo mas caro',
  'lo que mas gaste',
] as const

export const AVERAGE_DAILY_MARKERS = [
  'promedio diario',
  'promedio por dia',
  'promedio al dia',
  'gasto al dia',
  'gasto diario',
  'gasto por dia',
] as const

/**
 * Savings query phrasings that are safe as direct query signals without
 * colliding with transfer commands like "ahorre 50 mil".
 */
export const SAVINGS_DIRECT_QUERY_MARKERS = [
  'ahorro este mes',
  'ahorro del mes',
  'ahorros del mes',
  'ahorro al mes',
  'ahorro mensual',
  'cuanto ahorre',
  'cuanto he ahorrado',
  'cuanto ahorro',
  'he ahorrado',
  'guarde en ahorros',
] as const

/** Full savings marker list for `detectMeasure` once a sentence is already a query. */
export const SAVINGS_MARKERS = [
  ...SAVINGS_DIRECT_QUERY_MARKERS,
  'ahorre',
  'ahorrado',
  'ahorrando',
] as const

export const SAFE_TO_SPEND_MARKERS = [
  'cuanto me queda libre',
  'me queda libre',
  'queda libre',
  'cuanto me queda pa gastar',
  'me queda pa gastar',
  'pa gastar',
  'cuanto puedo gastar',
  'puedo gastar hoy',
  'puedo gastar',
  'plata libre',
  'saldo disponible',
  'tengo disponible',
  'me queda disponible',
  'disponible al dia',
  'disponible por dia',
  'disponible diario',
  'disponible hoy',
  'disponible para gastar',
  'disponible esta quincena',
  'libre para gastar',
  'cuanto tengo libre',
  'tengo libre',
] as const

export const INBOX_MARKERS = [
  'bandeja',
  'mensajes pendientes',
  'mensaje pendiente',
  'notificaciones pendientes',
  'notificacion pendiente',
  'mensajes por revisar',
  'bandeja de entrada',
  'mensaje sigue',
  'mensajes siguen',
  'mensaje queda',
  'mensajes quedan',
  'notificacion sigue',
] as const

export const RECEIPT_MARKERS = [
  'comprobantes por revisar',
  'comprobante por revisar',
  'comprobantes pendientes',
  'comprobante pendiente',
  'comprobantes tengo',
  'que comprobantes',
  'recibos por revisar',
  'facturas por revisar',
  'comprobante sigue',
  'comprobantes siguen',
  'comprobante queda',
  'comprobantes quedan',
  'recibo sigue',
  'recibos siguen',
] as const

export const BUDGET_MARKERS = ['presupuesto', 'presupuestos'] as const

// Payroll benefits. A bare "prima" with an amount is an income draft, so only
// explicit prima/prestaciones phrases become payroll queries.
export const PAYROLL_MARKERS = [
  'prestaciones',
  'cuando me llega la prima',
  'cuando llega la prima',
  'cuando me llega la prima de',
  'cuanto me llega de prima',
  'cuanto llega de prima',
  'cuanto es mi prima',
  'cuanto es la prima',
  'prima de junio',
  'prima de diciembre',
] as const

// Remunerated-pocket yield. Keep these explicit: a bare "intereses" can also
// describe debt interest, which is a cost, not a yield.
export const YIELD_MARKERS = [
  'cuanto rendi',
  'cuanto rendiste',
  'cuanto he rendido',
  'cuanto rentan',
  'cuanto renta',
  'rentan mis',
  'me rentan',
  'rentabilidad',
  'rendimiento',
  'rendimientos',
  'intereses ganados',
  'intereses generados',
  'cuanto gane de rendimiento',
  'cuanto gane por rendimiento',
] as const

// Keep bare "por pagar", "pendiente" and "pendientes" out of UPCOMING_MARKERS so
// "cuánto tengo por pagar este mes" stays classified as query_movements.
export const UPCOMING_MARKERS = [
  'que pagos',
  'que me falta por pagar',
  'que falta por pagar',
  'me falta por pagar',
  'que me toca pagar',
  'me toca pagar',
  'que viene',
  'que vienen',
  'pagos vienen',
  'que se viene',
  'sigue pendiente',
  'siguen pendientes',
  'queda pendiente',
  'quedan pendientes',
  'proximos pagos',
  'proximo pago',
  'pagos pendientes',
  'se me vence',
  'se vencen',
  'me vence',
  'me vencen',
] as const

export const RECEIVABLE_DIRECT_MARKERS = ['cuentas por cobrar', 'por cobrar', 'cobros'] as const

export const BALANCE_DIRECT_MARKERS = ['balance'] as const

export const DEBT_QUERY_ONLY_MARKERS = ['mis cuotas'] as const

const PROJECTION_DIRECT_MARKERS = [
  'como me va',
  'saldo previsto',
  'saldo estimado',
  'saldo futuro',
] as const

/**
 * Direct query/insight markers that beat fallback `create_movement` drafts
 * when there is no monetary amount (or only period day/year numbers).
 */
export const DIRECT_INSIGHT_QUERY_MARKERS = [
  ...LARGEST_EXPENSE_MARKERS,
  ...AVERAGE_DAILY_MARKERS,
  ...SAVINGS_DIRECT_QUERY_MARKERS,
  ...SAFE_TO_SPEND_MARKERS,
  ...INBOX_MARKERS,
  ...RECEIPT_MARKERS,
  ...BUDGET_MARKERS,
  ...PAYROLL_MARKERS,
  ...YIELD_MARKERS,
  ...UPCOMING_MARKERS,
  ...RECEIVABLE_DIRECT_MARKERS,
  ...BALANCE_DIRECT_MARKERS,
  ...DEBT_QUERY_ONLY_MARKERS,
  ...PROJECTION_DIRECT_MARKERS,
] as const

const MONEY_MARKER_RE = /\b(?:mil|k|millon(?:es)?|lucas?|pesos?|\$)\b/

/**
 * True when every extracted amount looks like a calendar day, day count, or
 * year rather than a monetary amount (e.g. "últimos 15 días", "del 5 al 12").
 */
export function hasPeriodOnlyNumbers(text: string, amounts: readonly AmountEntity[]): boolean {
  if (amounts.length === 0) return false
  if (MONEY_MARKER_RE.test(text)) return false
  return amounts.every(
    (amount) => amount.value <= 366 || (amount.value >= 2000 && amount.value <= 2100),
  )
}
