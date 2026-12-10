import { addDaysISO, daysInMonth } from '../../format'
import { hasAnyPhrase } from '../lexicon'
import { normalizeText, tokenizeNormalized, type NormalizedToken } from '../normalize'
import { segmentGluedText } from '../segment'
import type { ParsedEntities } from '../types'
import { parseQueryPeriod } from './period'
import type { QueryKind, QueryPeriod, QueryScope, QuerySpec } from './types'

const BREAKDOWN_MARKERS = [
  'en que',
  'desglose',
  'desglosame',
  'por categoria',
  'por categorias',
] as const

const BALANCE_MARKERS = [
  'cuanto tengo',
  'cuanto hay',
  'cuanta plata tengo',
  'cuanta plata me queda',
  'cuanto me queda',
  'saldo',
  'balance',
] as const

const DEBT_MARKERS = [
  'cuanto debo',
  'deuda',
  'deudas',
  'a quien le debo',
  'cuanto debo pagar',
] as const

const RECEIVABLE_MARKERS = [
  'me deben',
  'me debes',
  'me debe',
  'quien me debe',
  'quien tiene',
  'por cobrar',
  'cobros',
] as const

const UPCOMING_MARKERS = [
  'que pagos',
  'que me falta por pagar',
  'que falta por pagar',
  'me falta por pagar',
  'que viene',
  'que vienen',
  'pagos vienen',
  'que se viene',
  'proximos pagos',
  'proximo pago',
] as const

const PROJECTION_MARKERS = [
  'como voy',
  'como ando',
  'como quedo',
  'como quedaria',
  'me alcanza',
  'proyeccion',
  'proyectado',
  'a fin de mes',
  'fin de mes',
  'como termino',
  'como termina',
  'termino el mes',
  'termina el mes',
  'como me va',
] as const

// A trend is a monthly series. Keep projection-only phrases ("cómo voy",
// a bare "gráfica") out of this list so they still resolve as projections.
const TREND_MARKERS = [
  'tendencia',
  'por mes',
  'mensual',
  'evolucion',
  'grafica de gastos',
  'grafica de ingresos',
] as const

// Remunerated-pocket yield. Keep these explicit: a bare "intereses" can also
// describe debt interest, which is a cost, not a yield.
const YIELD_MARKERS = [
  'cuanto rendi',
  'cuanto rendiste',
  'cuanto he rendido',
  'rendimiento',
  'rendimientos',
  'intereses ganados',
  'intereses generados',
  'cuanto gane de rendimiento',
  'cuanto gane por rendimiento',
] as const

const PENDING_PAYMENT_MARKERS = [
  'tengo que pagar',
  'que tengo que pagar',
  'cuanto tengo que pagar',
  'cuanta tengo que pagar',
  'por pagar',
  'pendiente',
  'pendientes',
] as const

const PAYMENT_COMMITMENT_MARKERS = [
  'debo pagar',
  'tengo que pagar',
  'deberia pagar',
  'deberia de pagar',
  'hay que pagar',
] as const

const PAYMENT_QUERY_MARKERS = [
  'cuanto',
  'cuanta',
  'cuantos',
  'cuantas',
  'como',
  'que pagos',
  'que viene',
  'que vienen',
  'pagos vienen',
  'que tengo que pagar',
  'cuanto tengo que pagar',
  'cuanta tengo que pagar',
] as const

const PAST_MARKERS = [
  'gaste',
  'pague',
  'compre',
  'recibi',
  'ingrese',
  'cobre',
  'salio',
  'entro',
  'me pagaron',
  'me llego',
  'vendi',
  'gane',
  'saque',
  'abone',
] as const

const FUTURE_MARKERS = [
  'tengo que',
  'voy a',
  'viene',
  'vienen',
  'proximo',
  'proxima',
  'proximos',
  'proximas',
  'siguiente',
  'siguientes',
  'pagare',
  'como voy',
  'a fin de mes',
  'fin de mes',
  'como termino',
  'como termina',
  'termino el mes',
  'termina el mes',
] as const

const ALL_MARKERS = [
  'pendiente',
  'pendientes',
  'por pagar',
  'incluye pendientes',
  'incluir pendientes',
  'registrado',
  'registrados',
  'anotado',
  'anotados',
] as const

const PAID_MARKERS = ['solo lo pagado', 'solo pagado', 'pagado', 'pagados'] as const

const QUERY_SIGNALS = [
  'cuanto',
  'cuantos',
  'cuanta',
  'cuantas',
  'como',
  'que pagos',
  'que viene',
  'que vienen',
  'pagos vienen',
  'debo',
  'saldo',
  'balance',
  'quien',
  'cuando',
  'desglose',
  'desglosame',
  'en que',
  'por categoria',
  'por categorias',
  'proyeccion',
  'proyectado',
  'grafica',
  'tendencia',
  'por mes',
  'mensual',
  'evolucion',
  'grafica de gastos',
  'grafica de ingresos',
  'rendimiento',
  'rendimientos',
  'cuanto rendi',
  'cuanto rendiste',
  'cuanto he rendido',
  'intereses ganados',
  'intereses generados',
  'cuanto gane de rendimiento',
  'cuanto gane por rendimiento',
  'resumen',
  'total',
  'me deben',
  'me debes',
  'me debe',
  'por cobrar',
  'gastos',
  'ingresos',
  'movimientos',
  'pagos',
  'deudas',
  'cobros',
  'tengo que pagar',
  'que tengo que pagar',
  'que me falta por pagar',
  'que falta por pagar',
  'me falta por pagar',
  'me alcanza',
  'cual fue',
  'muestrame',
  'muestra mis',
] as const

const STRICT_QUERY_MARKERS = [
  'cuanto',
  'cuantos',
  'cuanta',
  'cuantas',
  'como',
  'cual fue',
  'muestrame',
  'muestra mis',
  'me alcanza',
  'que pagos',
  'que me falta por pagar',
  'que falta por pagar',
  'me falta por pagar',
  'que viene',
  'que vienen',
  'pagos vienen',
  'que tengo que pagar',
  'quien',
  'cuando',
  'desglose',
  'desglosame',
  'en que',
  'por categoria',
  'por categorias',
  'saldo',
  'balance',
  'proyeccion',
  'proyectado',
  'grafica',
  'rendimiento',
  'rendimientos',
  'cuanto rendi',
  'cuanto rendiste',
  'cuanto he rendido',
  'intereses ganados',
  'intereses generados',
  'cuanto gane de rendimiento',
  'cuanto gane por rendimiento',
  'resumen',
  'me deben',
  'me debes',
  'me debe',
  'por cobrar',
] as const

const EXPENSE_VERBS = [
  'gaste',
  'gasto',
  'pague',
  'pago',
  'compre',
  'compro',
  'salio',
  'saque',
  'abone',
  'pagar',
  'pagare',
  'gastar',
  'me costo',
  'se me fue',
] as const

const INCOME_VERBS = [
  'ingrese',
  'ingreso',
  'ingresos',
  'recibi',
  'recibo',
  'cobre',
  'cobro',
  'entro',
  'me pagaron',
  'me llego',
  'salario',
  'sueldo',
  'prima',
  'nomina',
  'consigne',
  'vendi',
  'gane',
] as const

const RECEIPT_EXPENSE_CONTEXT = [
  'luz',
  'agua',
  'gas',
  'internet',
  'celular',
  'telefono',
  'servicios',
  'factura',
] as const

const RECEIPT_INCOME_CONTEXT = ['salario', 'sueldo', 'nomina', 'prima', 'quincena'] as const

const MONTH_LABELS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

function normalizeQueryText(text: string): string {
  return segmentGluedText(normalizeText(text).text)
}

export interface ParseQuerySpecOptions {
  /** The text already went through normalizeText + segmentGluedText. */
  alreadyNormalized?: boolean
  /** Tokens of the normalized text, shared with the caller. */
  tokens?: readonly NormalizedToken[]
}

function isBarePaymentCommitment(text: string): boolean {
  return (
    hasAnyPhrase(text, PAYMENT_COMMITMENT_MARKERS) && !hasAnyPhrase(text, PAYMENT_QUERY_MARKERS)
  )
}

function detectKind(text: string): QueryKind {
  if (hasAnyPhrase(text, TREND_MARKERS)) return 'trend'
  if (hasAnyPhrase(text, YIELD_MARKERS)) return 'yields'
  if (hasAnyPhrase(text, BREAKDOWN_MARKERS)) return 'breakdown'
  if (hasAnyPhrase(text, RECEIVABLE_MARKERS)) return 'receivables'
  if (hasAnyPhrase(text, DEBT_MARKERS)) return 'debts'
  if (hasAnyPhrase(text, UPCOMING_MARKERS)) return 'upcoming'
  if (hasAnyPhrase(text, PROJECTION_MARKERS)) return 'projection'
  if (hasAnyPhrase(text, PENDING_PAYMENT_MARKERS)) return 'upcoming'
  if (hasAnyPhrase(text, BALANCE_MARKERS) && !hasAnyPhrase(text, PENDING_PAYMENT_MARKERS)) {
    return 'balance'
  }
  if (hasAnyPhrase(text, ['pagos']) && !hasAnyPhrase(text, PAST_MARKERS)) return 'upcoming'
  return 'movements'
}

function detectMovementKind(
  text: string,
  entities: ParsedEntities,
  tokenTexts?: ReadonlySet<string>,
): 'income' | 'expense' | undefined {
  if (entities.kind !== undefined) return entities.kind.kind

  const tokens = tokenTexts ?? new Set(tokenizeNormalized(text).map((token) => token.text))
  const hasReceiptNoun = tokens.has('recibo') || tokens.has('recibos')
  if (
    hasReceiptNoun &&
    hasAnyPhrase(text, RECEIPT_EXPENSE_CONTEXT) &&
    !hasAnyPhrase(text, RECEIPT_INCOME_CONTEXT)
  ) {
    return 'expense'
  }

  if (hasAnyPhrase(text, INCOME_VERBS)) return 'income'
  if (hasAnyPhrase(text, EXPENSE_VERBS)) return 'expense'
  return undefined
}

function detectScope(
  kind: QueryKind,
  text: string,
  defaultScope: QueryScope,
): QueryScope | undefined {
  if (kind === 'balance' || kind === 'debts' || kind === 'receivables' || kind === 'yields') {
    return undefined
  }
  if (hasAnyPhrase(text, PAID_MARKERS)) return 'paid'
  if (hasAnyPhrase(text, ALL_MARKERS)) return 'all'
  if (hasAnyPhrase(text, PAST_MARKERS)) return 'paid'
  if (hasAnyPhrase(text, FUTURE_MARKERS)) return 'registered'
  if (kind === 'upcoming' || kind === 'projection') return 'registered'
  return defaultScope
}

function detectHorizonDays(text: string): number | undefined {
  const patterns = [
    /\b(?:proximos?|siguientes?)\s+(\d{1,3})\s+dias?\b/,
    /\b(?:en|dentro de)\s+(\d{1,3})\s+dias?\b/,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match === null) continue
    const days = Number.parseInt(match[1] ?? '', 10)
    if (Number.isInteger(days) && days > 0 && days <= 366) return days
  }
  return undefined
}

function currentMonthPeriod(todayISO: string): QueryPeriod {
  const month = Number.parseInt(todayISO.slice(5, 7), 10)
  return {
    id: 'this_month',
    startISO: `${todayISO.slice(0, 7)}-01`,
    endISO: todayISO,
    label: MONTH_LABELS[month - 1] ?? 'Este mes',
    direction: 'current',
  }
}

function fullMonthPeriod(todayISO: string): QueryPeriod {
  const year = Number.parseInt(todayISO.slice(0, 4), 10)
  const month = Number.parseInt(todayISO.slice(5, 7), 10)
  return {
    id: 'this_month',
    startISO: `${todayISO.slice(0, 7)}-01`,
    endISO: `${todayISO.slice(0, 7)}-${String(daysInMonth(year, month)).padStart(2, '0')}`,
    label: MONTH_LABELS[month - 1] ?? 'Este mes',
    direction: 'current',
  }
}

function isCurrentMonthToDate(period: QueryPeriod, todayISO: string): boolean {
  return (
    period.direction === 'current' &&
    period.startISO === `${todayISO.slice(0, 7)}-01` &&
    period.endISO === todayISO
  )
}

function nextDaysPeriod(todayISO: string, days: number): QueryPeriod {
  const id: QueryPeriod['id'] = days === 7 ? 'next_7_days' : days === 30 ? 'next_30_days' : 'custom'
  return {
    id,
    startISO: todayISO,
    endISO: addDaysISO(todayISO, Math.max(0, days - 1)),
    label: `Próximos ${days} días`,
    direction: 'future',
  }
}

function resolvePeriod(
  kind: QueryKind,
  text: string,
  todayISO: string,
  horizonDays: number | undefined,
): QueryPeriod | undefined {
  if (kind === 'balance' || kind === 'debts' || kind === 'receivables') return undefined

  const defaultDirection = kind === 'upcoming' ? 'future' : 'current'
  // Callers pass text that normalizeQueryText already produced.
  const parsed = parseQueryPeriod(text, todayISO, defaultDirection, true)

  // A projection looks forward to the end of the month. Period parsing clamps
  // "este mes" to today for spending queries, so extend that one case.
  if (kind === 'projection') {
    if (parsed === null || isCurrentMonthToDate(parsed, todayISO)) {
      return fullMonthPeriod(todayISO)
    }
    return parsed
  }

  if (kind === 'upcoming') {
    if (parsed === null) return nextDaysPeriod(todayISO, horizonDays ?? 30)
    if (isCurrentMonthToDate(parsed, todayISO)) return fullMonthPeriod(todayISO)
    return parsed
  }
  if (parsed !== null) return parsed
  if (kind === 'movements' || kind === 'breakdown' || kind === 'yields') {
    return currentMonthPeriod(todayISO)
  }
  return undefined
}

function detectGrouping(text: string, kind: QueryKind): QuerySpec['grouping'] {
  if (kind === 'breakdown') return 'category'
  if (kind === 'trend' || hasAnyPhrase(text, TREND_MARKERS)) return 'month'
  return 'none'
}

/** Converts a query intent plus its entities into an executable query spec. */
export function parseQuerySpec(
  text: string,
  entities: ParsedEntities,
  todayISO: string,
  defaultScope: QueryScope = 'paid',
  options?: ParseQuerySpecOptions,
): QuerySpec | null {
  const normalized = options?.alreadyNormalized ? text : normalizeQueryText(text)
  const tokenTexts =
    options?.tokens !== undefined
      ? new Set(options.tokens.map((token) => token.text))
      : undefined

  // "debo pagar el arriendo" is a movement, not a query. Only an explicit
  // interrogative ("cuánto tengo que pagar") turns it into one.
  if (isBarePaymentCommitment(normalized)) return null

  // A sentence that carries an amount and no query marker is a registration.
  if (entities.amounts.length > 0 && !hasAnyPhrase(normalized, STRICT_QUERY_MARKERS)) {
    return null
  }

  if (!hasAnyPhrase(normalized, QUERY_SIGNALS)) return null

  const kind = detectKind(normalized)
  const horizonDays = detectHorizonDays(normalized)
  const movementKind = detectMovementKind(normalized, entities, tokenTexts)
  const category = entities.categories[0]?.category
  const pocketId = entities.pockets[0]?.pocketId
  const scope = detectScope(kind, normalized, defaultScope)
  const period = resolvePeriod(kind, normalized, todayISO, horizonDays)
  const grouping = detectGrouping(normalized, kind)

  return {
    kind,
    ...(period !== undefined ? { period } : {}),
    ...(movementKind !== undefined ? { movementKind } : {}),
    ...(category !== undefined ? { category } : {}),
    ...(pocketId !== undefined ? { pocketId } : {}),
    ...(horizonDays !== undefined || kind === 'upcoming' ? { horizonDays: horizonDays ?? 30 } : {}),
    grouping,
    ...(scope !== undefined ? { scope } : {}),
  }
}
