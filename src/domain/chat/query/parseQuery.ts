import { expenseCategory, UNCATEGORIZED } from '../../expenseCategory'
import { addDaysISO, daysInMonth } from '../../format'
import type { ProfileId } from '../../profiles'
import { parseAmounts } from '../amounts'
import { findCategories, hasAnyPhrase, MERCHANT_CATEGORY_ALIASES } from '../lexicon'
import {
  isAffirmativeSi,
  type NormalizedToken,
  normalizeText,
  tokenizeNormalized,
} from '../normalize'
import { segmentGluedText } from '../segment'
import type { ParsedEntities } from '../types'
import { previousPeriodFor } from './comparison'
import { parseQueryPeriod } from './period'
import { detectHorizonDays, isFutureProjection } from './projectionText'
import { isSavingsRequest, parseSavingsQuery } from './savingsQueries'
import {
  AVERAGE_DAILY_MARKERS,
  BUDGET_MARKERS,
  DEBT_QUERY_ONLY_MARKERS,
  hasPeriodOnlyNumbers,
  INBOX_MARKERS,
  LARGEST_EXPENSE_MARKERS,
  PAYROLL_MARKERS,
  RECEIPT_MARKERS,
  RECEIVABLE_DIRECT_MARKERS,
  SAFE_TO_SPEND_MARKERS,
  SAVINGS_DIRECT_QUERY_MARKERS,
  SAVINGS_MARKERS,
  UPCOMING_MARKERS,
  YIELD_MARKERS,
} from './signals'
import { asksForDailySpending } from './spendingPeriod'
import { parseToolQuery } from './toolQuery'
import type { QueryKind, QueryPeriod, QueryScope, QuerySpec } from './types'

const PAYDAY_MARKERS = [
  'cuando me pagan',
  'cuando pagan',
  'cuando me llega',
  'cuando me llega la plata',
  'cuando recibo',
  'cuando me consignan',
  'cuando consignan',
] as const

const NET_MARKERS = ['neto', 'diferencia', 'flujo'] as const

const EXTRA_QUERY_SIGNALS = [
  ...SAFE_TO_SPEND_MARKERS,
  'cuando me pagan',
  'cuando pagan',
  ...SAVINGS_DIRECT_QUERY_MARKERS,
  ...AVERAGE_DAILY_MARKERS,
  ...LARGEST_EXPENSE_MARKERS,
  ...DEBT_QUERY_ONLY_MARKERS,
  ...UPCOMING_MARKERS,
  ...YIELD_MARKERS,
  ...RECEIVABLE_DIRECT_MARKERS,
  'promedio',
] as const

const TYPO_FIXES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcunto\b/g, 'cuanto'],
  [/\bcuato\b/g, 'cuanto'],
  [/\bcmo\b/g, 'como'],
  [/\bdevo\b/g, 'debo'],
  [/\bqe\b/g, 'que'],
  [/\bq\b/g, 'que'],
  [/\bk\b/g, 'que'],
  [/\btngo\b/g, 'tengo'],
  [/\bkeda\b/g, 'queda'],
  [/\bgste\b/g, 'gaste'],
]

/** Tolerates the common aborted-keystroke spellings of the query markers. */
export function fixQueryTypos(text: string): string {
  let result = text
  for (const [pattern, replacement] of TYPO_FIXES) result = result.replace(pattern, replacement)
  return result
}

const BREAKDOWN_MARKERS = [
  'en que',
  'donde gaste',
  'donde se me va',
  'en que se me esta yendo',
  'en que se me va',
  'en que se va mi plata',
  'en que se me va la plata',
  'desglose',
  'desglosame',
  'por categoria',
  'por categorias',
] as const

const EVENT_MARKERS = [
  'lista de gastos',
  'lista de ingresos',
  'lista de movimientos',
  'detalle de gastos',
  'detalle de ingresos',
  'detalle de movimientos',
  'muestrame los gastos',
  'muestrame mis gastos',
  'muestrame los movimientos',
  'muestrame mis movimientos',
  'muestrame los ingresos',
  'muestrame mis ingresos',
  'ver movimientos',
  'ver mis movimientos',
  'ver los movimientos',
  'ver gastos',
  'ver mis gastos',
  'que gastos tuve',
  'que compras hice',
  'que movimientos tuve',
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
  'cuanto pago en cuotas',
  'mis cuotas',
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
  'cuanto preste',
  'cuanta plata preste',
  'cuanto he prestado',
  'por cobrar',
  'cuentas por cobrar',
  'cobros',
] as const

const PROJECTION_MARKERS = [
  'como voy',
  'como ando',
  'como quedo',
  'como quedaria',
  'me alcanza',
  'proyeccion',
  'proyectado',
  'saldo previsto',
  'saldo estimado',
  'saldo futuro',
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
  'evolucionado',
  'han evolucionado',
  'grafica de gastos',
  'grafica de ingresos',
] as const

// Copilot briefing: a quincena/month status read, not a raw projection.
const BRIEFING_MARKERS = [
  'briefing',
  'resumen de la quincena',
  'resumen de quincena',
  'resumen quincena',
  'como voy esta quincena',
  'como voy este ciclo',
  'como voy en esta quincena',
  'como voy en la quincena',
  'como voy este mes',
  'como voy en el mes',
  'como va esta quincena',
  'como va la quincena',
  'como va mi quincena',
  'resumen de mi quincena',
] as const

const AFFORDABILITY_MARKERS = [
  'cuando puedo comprar',
  'cuando podria comprar',
  'cuando me alcanza para',
  'cuando me alcanza',
] as const

const NET_WORTH_MARKERS = [
  'patrimonio',
  'patrimonio neto',
  'situacion financiera',
  'radiografia financiera',
] as const

const RATE_COMPARISON_MARKERS = [
  'deuda tiene mas interes',
  'deuda mas cara',
  'compara mis tasas',
  'comparar tasas',
  'comparacion de tasas',
  'tasas de interes',
] as const

const INCOME_SPLIT_MARKERS = [
  'se reparte mi salario',
  'se reparte mi ingreso',
  'distribucion de mi salario',
  'distribucion mensual del salario',
  'distribucion mensual del ingreso',
  'distribucion de mis ingresos',
] as const

const PENDING_PAYMENT_MARKERS = [
  'tengo que pagar',
  'que tengo que pagar',
  'que debo pagar',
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
  'que debo pagar',
  'cuanto tengo que pagar',
  'cuanta tengo que pagar',
] as const

const PAST_MARKERS = [
  'gaste',
  'he gastado',
  'derroche',
  'mecatie',
  'solte',
  'pague',
  'he pagado',
  'compre',
  'he comprado',
  'se me fue',
  'se me ha ido',
  'recibi',
  'he recibido',
  'ingrese',
  'cobre',
  'salio',
  'entro',
  'me pagaron',
  'me han pagado',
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
  'evolucionado',
  'han evolucionado',
  'compara',
  'comparar',
  'vs',
  'versus',
  'mas o menos que',
  'donde se me va',
  'se me vence',
  'se vencen',
  'me vence',
  'me vencen',
  'cuanto rentan',
  'cuanto renta',
  'rentabilidad',
  'patrimonio',
  'situacion financiera',
  'radiografia financiera',
  'deuda tiene mas interes',
  'deuda mas cara',
  'compara mis tasas',
  'comparar tasas',
  'comparacion de tasas',
  'tasas de interes',
  'se reparte mi salario',
  'se reparte mi ingreso',
  'distribucion de mi salario',
  'distribucion mensual del salario',
  'distribucion mensual del ingreso',
  'distribucion de mis ingresos',
  'cuando puedo comprar',
  'cuando podria comprar',
  'cuando me alcanza',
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
  'cual es',
  'cuales son',
  'cuales fueron',
  'donde gaste',
  'muestrame',
  'muestra mis',
  ...EVENT_MARKERS,
] as const

const STRICT_QUERY_MARKERS = [
  'cuanto',
  'cuantos',
  'cuanta',
  'cuantas',
  'como',
  'cual fue',
  'cual es',
  'cuales son',
  'cuales fueron',
  'donde gaste',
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
  'he gastado',
  'derroche',
  'mecatie',
  'solte',
  'pague',
  'pago',
  'he pagado',
  'compre',
  'compro',
  'he comprado',
  'salio',
  'saque',
  'abone',
  'pagar',
  'pagare',
  'gastar',
  'me costo',
  'se me fue',
  'se me ha ido',
  'llevo gastado',
  'llevo',
  'me falta',
  'falta',
  'debo',
  'devo',
] as const

const INCOME_VERBS = [
  'ingrese',
  'ingreso',
  'ingresos',
  'recibi',
  'recibo',
  'he recibido',
  'cobre',
  'cobro',
  'entro',
  'me pagaron',
  'me han pagado',
  'me llego',
  'salario',
  'sueldo',
  'prima',
  'nomina',
  'consigne',
  'vendi',
  'gane',
  'he ganado',
  'ganado',
  'me pagan',
  'me consignan',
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
  /**
   * Raw user text, when the normalized text alone lost evidence the query
   * lane needs (the accent/comma of an affirmative "sí gasté…").
   */
  rawText?: string
  activeProfile?: ProfileId
}

function isBarePaymentCommitment(text: string): boolean {
  return (
    hasAnyPhrase(text, PAYMENT_COMMITMENT_MARKERS) && !hasAnyPhrase(text, PAYMENT_QUERY_MARKERS)
  )
}

function detectKind(text: string): QueryKind {
  // A bare "bolsillos" asks for the pocket balances, not movements.
  if (/^\s*bolsillos?\s*$/.test(text)) return 'balance'
  if (hasAnyPhrase(text, INBOX_MARKERS)) return 'inbox'
  if (hasAnyPhrase(text, RECEIPT_MARKERS)) return 'receipts'
  if (hasAnyPhrase(text, AFFORDABILITY_MARKERS)) return 'affordability'
  if (hasAnyPhrase(text, NET_WORTH_MARKERS)) return 'net_worth'
  if (hasAnyPhrase(text, RATE_COMPARISON_MARKERS)) return 'rate_comparison'
  if (hasAnyPhrase(text, INCOME_SPLIT_MARKERS)) return 'income_split'
  // A briefing beats projection/trend, payroll beats the generic payday
  // reading, and budgets beat movement fallbacks.
  if (hasAnyPhrase(text, BRIEFING_MARKERS)) return 'briefing'
  if (hasAnyPhrase(text, PAYROLL_MARKERS)) return 'payroll'
  if (hasAnyPhrase(text, BUDGET_MARKERS)) return 'budgets'
  // Safe-to-spend must win over balance ("cuánto me queda libre" contains
  // the balance marker "cuanto me queda").
  if (hasAnyPhrase(text, SAFE_TO_SPEND_MARKERS)) return 'safe_to_spend'
  if (hasAnyPhrase(text, PAYDAY_MARKERS)) return 'upcoming'
  if (MERCHANT_BREAKDOWN_RE.test(text)) return 'breakdown'
  if (hasAnyPhrase(text, BREAKDOWN_MARKERS)) return 'breakdown'
  if (hasAnyPhrase(text, TREND_MARKERS)) return 'trend'
  if (hasAnyPhrase(text, YIELD_MARKERS)) return 'yields'
  if (hasAnyPhrase(text, EVENT_MARKERS)) return 'events'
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

  // "¿cuándo me pagan?" is payday income unless an expense noun says otherwise.
  if (hasAnyPhrase(text, PAYDAY_MARKERS)) {
    const expenseContext = ['arriendo', 'renta', 'servicios', 'factura', 'luz', 'agua', 'internet']
    return expenseContext.some((word) => tokens.has(word)) ? 'expense' : 'income'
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
  if (
    kind === 'balance' ||
    kind === 'safe_to_spend' ||
    kind === 'debts' ||
    kind === 'receivables' ||
    kind === 'yields' ||
    kind === 'briefing' ||
    kind === 'what_if' ||
    kind === 'payroll' ||
    kind === 'budgets'
  ) {
    return undefined
  }
  if (hasAnyPhrase(text, PAID_MARKERS)) return 'paid'
  if (hasAnyPhrase(text, ALL_MARKERS)) return 'all'
  if (hasAnyPhrase(text, PAST_MARKERS)) return 'paid'
  if (hasAnyPhrase(text, FUTURE_MARKERS)) return 'registered'
  if (kind === 'upcoming' || kind === 'projection') return 'registered'
  return defaultScope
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
    period.id === 'this_month' &&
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
  if (
    kind === 'balance' ||
    kind === 'safe_to_spend' ||
    kind === 'debts' ||
    kind === 'receivables' ||
    kind === 'what_if' ||
    kind === 'payroll' ||
    kind === 'budgets'
  )
    return undefined

  if (kind === 'projection' && horizonDays !== undefined) return undefined
  const defaultDirection = kind === 'upcoming' || kind === 'projection' ? 'future' : 'current'
  // Callers pass text that normalizeQueryText already produced.
  const parsed = parseQueryPeriod(text, todayISO, defaultDirection, true)

  if (kind === 'briefing') {
    if (hasAnyPhrase(text, ['como voy este mes', 'como voy en el mes']))
      return currentMonthPeriod(todayISO)
    return parsed ?? parseQueryPeriod('esta quincena', todayISO, 'current') ?? undefined
  }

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
    // Never truncate a future-facing period at today: extend current windows
    // (week, quincena, year) to their full span.
    if (parsed.id === 'this_week') {
      return { ...parsed, endISO: addDaysISO(parsed.startISO, 6) }
    }
    if (parsed.id === 'this_semimonth') {
      const year = Number.parseInt(parsed.startISO.slice(0, 4), 10)
      const month = Number.parseInt(parsed.startISO.slice(5, 7), 10)
      const startDay = Number.parseInt(parsed.startISO.slice(8, 10), 10)
      const endDay = startDay === 1 ? 15 : daysInMonth(year, month)
      return { ...parsed, endISO: parsed.startISO.slice(0, 8) + String(endDay).padStart(2, '0') }
    }
    if (parsed.id === 'this_year') {
      return { ...parsed, endISO: parsed.startISO.slice(0, 4) + '-12-31' }
    }
    return parsed
  }
  if (parsed !== null) return parsed
  if (kind === 'movements' || kind === 'breakdown' || kind === 'yields') {
    return currentMonthPeriod(todayISO)
  }
  return undefined
}

const MERCHANT_BREAKDOWN_RE =
  /\b(?:por\s+comercios?|en\s+que\s+(?:comercios|sitios|lugares|tiendas|establecimientos)|donde\s+gaste\s+mas)\b/
const TOP_LIMIT_RE =
  /\b(?:top\s+(\d{1,2})|(?:los\s+|mis\s+)?(\d{1,2})\s+(?:gastos|movimientos|compras)\s+(?:mas\s+grandes|mayores))\b/
const MIN_AMOUNT_RE =
  /\b(?:mayores?|mas\s+de|por\s+encima\s+de|arriba\s+de|sobre)\s+(?:a\s+)?(\$?\d[\d.,]*(?:\s*(?:k|mil|m|mm|millon(?:es)?|lucas?|palos?))?)\b/
const MAX_AMOUNT_RE =
  /\b(?:menores?|menos\s+de|por\s+debajo\s+de|abajo\s+de|hasta)\s+(?:a\s+)?(\$?\d[\d.,]*(?:\s*(?:k|mil|m|mm|millon(?:es)?|lucas?|palos?))?)\b/
const RECURRING_SOURCE_RE = /\b(?:gastos?\s+fijos?|pagos?\s+fijos?|recurrentes?)\b/
const ONCE_SOURCE_RE = /\b(?:gastos?\s+puntuales?|gastos?\s+hormiga|gastos?\s+ocasionales?)\b/
const EXCLUDE_CATEGORY_RE =
  /\b(?:sin\s+contar|excepto|excluyendo)\s+(?:el\s+|la\s+|los\s+|las\s+)?([a-z]+)/

function parseBoundAmount(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const entity = parseAmounts(raw)[0]
  if (!entity || entity.value <= 0) return undefined
  return Math.round(entity.ambiguous && entity.value < 1000 ? entity.value * 1_000 : entity.value)
}

function extractTopLimit(text: string): { limit: number; sortBy: 'amount' } | undefined {
  const match = TOP_LIMIT_RE.exec(text)
  if (!match) return undefined
  const parsed = Number.parseInt(match[1] ?? match[2] ?? '', 10)
  if (!Number.isInteger(parsed) || parsed < 1) return undefined
  return { limit: Math.min(20, parsed), sortBy: 'amount' }
}

function extractAmountBounds(text: string): { minAmount?: number; maxAmount?: number } {
  const minAmount = parseBoundAmount(MIN_AMOUNT_RE.exec(text)?.[1])
  const maxAmount = parseBoundAmount(MAX_AMOUNT_RE.exec(text)?.[1])
  return {
    ...(minAmount !== undefined ? { minAmount } : {}),
    ...(maxAmount !== undefined ? { maxAmount } : {}),
  }
}

function extractSourceFilter(text: string): QuerySpec['sourceFilter'] {
  if (RECURRING_SOURCE_RE.test(text)) return 'recurring'
  if (ONCE_SOURCE_RE.test(text)) return 'once'
  return undefined
}

function extractExcludeCategory(text: string): string | undefined {
  const raw = EXCLUDE_CATEGORY_RE.exec(text)?.[1]
  if (!raw) return undefined
  return findCategories(raw)[0]?.category
}

function detectGrouping(text: string, kind: QueryKind): QuerySpec['grouping'] {
  if (MERCHANT_BREAKDOWN_RE.test(text) && (kind === 'breakdown' || kind === 'movements')) {
    return 'merchant'
  }
  if (kind === 'breakdown') return 'category'
  if (kind === 'trend' || hasAnyPhrase(text, TREND_MARKERS)) return 'month'
  return 'none'
}

function barePreviousReference(text: string): boolean {
  return /^(?:la\s+|el\s+)?(?:pasada|anterior|previa)$/.test(text.trim())
}

/** Parses an explicit "X vs Y" comparison before the single-period default. */
function explicitComparisonPeriods(
  text: string,
  todayISO: string,
): { period?: QueryPeriod; comparePeriod?: QueryPeriod } {
  const match = /\b(?:vs\.?|versus)\b/.exec(text)
  if (match === null) return {}
  const left = text.slice(0, match.index).trim()
  const right = text.slice(match.index + match[0].length).trim()
  if (left === '' || right === '') return {}

  const leftPeriod = parseQueryPeriod(left, todayISO, 'current', true)
  let rightPeriod = parseQueryPeriod(right, todayISO, 'past', true)
  // "esta quincena vs la pasada": the bare shorthand borrows its unit from the left side.
  if (rightPeriod === null && barePreviousReference(right) && leftPeriod !== null) {
    rightPeriod =
      leftPeriod.id === 'this_semimonth'
        ? parseQueryPeriod('quincena pasada', todayISO, 'past', true)
        : previousPeriodFor(leftPeriod, todayISO)
  }
  if (rightPeriod === null) {
    return leftPeriod !== null ? { period: leftPeriod } : {}
  }
  return {
    ...(leftPeriod !== null ? { period: leftPeriod } : {}),
    comparePeriod: rightPeriod,
  }
}

function detectMeasure(text: string): QuerySpec['measure'] | undefined {
  if (hasAnyPhrase(text, AVERAGE_DAILY_MARKERS)) return 'average_daily'
  if (hasAnyPhrase(text, LARGEST_EXPENSE_MARKERS)) return 'largest_expense'
  if (hasAnyPhrase(text, SAVINGS_MARKERS)) return 'savings'
  return undefined
}
interface WhatIfDetection {
  amount: number
  mode: 'expense' | 'income' | 'debt_payment'
  debtName?: string
}

/**
 * Hypothetical spend/pay phrasing with an amount («si gasto 200 mil…»,
 * «y si pago 300k a la tarjeta», «me alcanza si pago 120k…»). Without an
 * amount there is nothing to simulate, so detection returns null and the
 * phrase keeps its previous hypothetical/unknown reading.
 */
function detectWhatIf(
  text: string,
  entities: ParsedEntities,
  affirmativeSi = false,
): WhatIfDetection | null {
  // "sí, gasté 20 mil…" registers an expense; it is not a simulation.
  if (affirmativeSi) return null
  const hypothetical =
    /^\s*(?:y\s+)?si\b/.test(text) ||
    /\bsi\s+(?:gasto|gastas|gastaste|pago|pagas|pague|me\s+pagan|compro|compras|compre|recibo|recibes|llego|me\s+llega|me\s+llegan|me\s+consignan|me\s+queda|tengo|ahorro|ahorras|abono|abonas|gano)\b/.test(
      text,
    ) ||
    /\bme\s+alcanza(?:n)?\b.*?\b(?:si|para)\b/.test(text) ||
    /\bpuedo\s+comprar\b/.test(text) ||
    /\bque\s+pasa\s+si\b/.test(text) ||
    /\by\s+si\b/.test(text)
  if (!hypothetical) return null

  const amountEntity = entities.amounts.find((item) => !item.ambiguous) ?? entities.amounts[0]
  if (amountEntity === undefined) return null
  const amount = Math.round(
    amountEntity.ambiguous ? amountEntity.value * 1_000 : amountEntity.value,
  )
  if (!Number.isFinite(amount) || amount <= 0) return null

  const paysDebt =
    /\b(?:pago|pagas|pague|abono|abonas|abone)\b/.test(text) &&
    /\b(?:tarjeta|deuda|credito|prestamo)\b/.test(text)
  if (paysDebt) {
    const debtWord = /\b(tarjeta|credito|deuda|prestamo)\b/.exec(text)?.[1]
    return {
      amount,
      mode: 'debt_payment',
      ...(debtWord !== undefined ? { debtName: debtWord } : {}),
    }
  }

  const receives =
    /\b(?:recibo|recibes|gano|ganas|me\s+llega|me\s+llegan|me\s+pagan|me\s+consignan)\b/.test(
      text,
    ) && !/\b(?:gasto|gastas|pago|pagas|compro|compras)\b/.test(text)
  if (receives) return { amount, mode: 'income' }

  return { amount, mode: 'expense' }
}

/** Converts a query intent plus its entities into an executable query spec. */
export function parseQuerySpec(
  text: string,
  entities: ParsedEntities,
  todayISO: string,
  defaultScope: QueryScope = 'paid',
  options?: ParseQuerySpecOptions,
): QuerySpec | null {
  const baseNormalized = options?.alreadyNormalized ? text : normalizeQueryText(text)
  const normalized = fixQueryTypos(baseNormalized)
  const tool = parseToolQuery(normalized, options?.rawText ?? text, {
    activeProfile: options?.activeProfile,
  })
  if (tool) return tool
  const tokenTexts =
    options?.tokens !== undefined && normalized === baseNormalized
      ? new Set(options.tokens.map((token) => token.text))
      : undefined

  const isAffordability = hasAnyPhrase(normalized, AFFORDABILITY_MARKERS)
  const affirmativeSi = isAffirmativeSi(options?.rawText ?? text, normalized)
  const whatIf = isAffordability ? null : detectWhatIf(normalized, entities, affirmativeSi)
  const intentText = normalized.replace(/\bdel? 16 (?:a|al|hasta) (?:el )?fin de mes\b/g, '')
  const futureProjection = isFutureProjection(intentText)

  // A single-token input naming a category or pocket ("comida",
  // "transporte", "bolsillos") is already classified as a query by
  // intent.ts; it must yield a valid spec here instead of a dead null.
  const bareToken = tokenizeNormalized(normalized)[0]?.text ?? ''
  const isSingleToken = tokenizeNormalized(normalized).length === 1
  const explicitCategory = /\bsin categoria\b/.test(normalized)
    ? UNCATEGORIZED
    : /\balimentacion\b/.test(normalized)
      ? expenseCategory('alimentacion')
      : undefined
  const isBareEntityQuery =
    normalized === 'sin categoria' ||
    (isSingleToken &&
      (explicitCategory !== undefined ||
        entities.categories.length > 0 ||
        entities.pockets.length > 0 ||
        bareToken === 'bolsillo' ||
        bareToken === 'bolsillos'))

  // Pending-triage questions carry no financial signal, so they resolve
  // before the guards below; the engine reads them from the triage snapshot.
  if (whatIf === null) {
    if (hasAnyPhrase(normalized, INBOX_MARKERS)) return { kind: 'inbox' }
    if (hasAnyPhrase(normalized, RECEIPT_MARKERS)) return { kind: 'receipts' }
    if (
      isSavingsRequest(normalized) ||
      /[¿?]/.test(options?.rawText ?? text) ||
      hasAnyPhrase(normalized, STRICT_QUERY_MARKERS)
    ) {
      const savings = parseSavingsQuery(normalized, todayISO)
      if (savings) return savings
    }
  }

  const topLimit = whatIf === null ? extractTopLimit(normalized) : undefined
  const amountBounds = whatIf === null ? extractAmountBounds(normalized) : {}
  const hasFilterBound =
    topLimit !== undefined ||
    amountBounds.minAmount !== undefined ||
    amountBounds.maxAmount !== undefined

  // A what-if carries its own signal (conditional verb + amount), so it must
  // not be rejected by the registration/query-marker guards below.
  if (whatIf === null && !futureProjection && !isAffordability) {
    // "debo pagar el arriendo" is a movement, not a query. Only an explicit
    // interrogative ("cuánto tengo que pagar") turns it into one.
    if (isBarePaymentCommitment(normalized)) return null

    // A sentence that carries an amount and no query marker is a registration,
    // unless the only numbers belong to a parsed period on an explicit query noun
    // ("gastos del 5 al 12", "gastos últimos 15 días").
    const periodOnlyNumbers =
      hasAnyPhrase(normalized, QUERY_SIGNALS) &&
      parseQueryPeriod(normalized, todayISO, 'current', true) !== null &&
      hasPeriodOnlyNumbers(normalized, entities.amounts)
    if (
      entities.amounts.length > 0 &&
      !periodOnlyNumbers &&
      !hasFilterBound &&
      !hasAnyPhrase(normalized, STRICT_QUERY_MARKERS) &&
      !hasAnyPhrase(normalized, EXTRA_QUERY_SIGNALS)
    ) {
      return null
    }

    if (
      !isBareEntityQuery &&
      !hasAnyPhrase(normalized, QUERY_SIGNALS) &&
      !hasAnyPhrase(normalized, EXTRA_QUERY_SIGNALS) &&
      !hasAnyPhrase(normalized, BRIEFING_MARKERS) &&
      !hasAnyPhrase(normalized, PAYROLL_MARKERS) &&
      !hasAnyPhrase(normalized, BUDGET_MARKERS) &&
      // A pending-payment or projection phrase («qué sigue pendiente»,
      // «voy a llegar a fin de mes») is itself the signal; detectKind maps it.
      !hasAnyPhrase(normalized, PENDING_PAYMENT_MARKERS) &&
      !hasAnyPhrase(normalized, PROJECTION_MARKERS)
    ) {
      return null
    }
  }

  let kind: QueryKind = isAffordability
    ? 'affordability'
    : whatIf !== null
      ? 'what_if'
      : futureProjection
        ? 'projection'
        : detectKind(intentText)
  // "gastos últimos 3 meses" and "ingresos vs gastos últimos 6 meses" ask for a
  // monthly trend, not a single summed movement or a bogus period comparison.
  const isIncomeVsExpense = /\bingresos?\s+vs\.?\s+gastos?\b|\bgastos?\s+vs\.?\s+ingresos?\b/.test(
    normalized,
  )
  const isMultiMonthSpan = /\bultimos?\s+(?:[2-9]|1[0-2])\s+meses\b/.test(normalized)
  if ((isIncomeVsExpense || isMultiMonthSpan) && kind === 'movements') {
    kind = 'trend'
  }
  if (topLimit !== undefined && (kind === 'movements' || kind === 'events')) {
    kind = 'events'
  }
  if (
    (amountBounds.minAmount !== undefined || amountBounds.maxAmount !== undefined) &&
    kind === 'movements' &&
    !hasAnyPhrase(normalized, ['cuanto', 'total', 'suma'])
  ) {
    kind = 'events'
  }
  const measure = detectMeasure(normalized)
  if (
    measure !== undefined &&
    (kind === 'movements' || kind === 'breakdown' || kind === 'events')
  ) {
    kind = 'movements'
  }
  const horizonDays = detectHorizonDays(normalized)
  const detectedMovementKind = isIncomeVsExpense
    ? undefined
    : detectMovementKind(normalized, entities, tokenTexts)
  const TRAILING_ENTITY_PERIOD_RE =
    /\s+(?:hoy|ayer|antier|anteayer|ahora|actualmente|este\s+mes|el\s+mes\s+pasado|esta\s+semana|la\s+semana\s+pasada|esta\s+quincena)$/
  const DEBT_FILTER_RE =
    /(?:debo|deuda|saldo|falta|pendiente)\s+(?:de\s+|en\s+|con\s+)?(?:la\s+|el\s+|mi\s+)?(?:tarjeta\s+)?([a-z0-9][a-z0-9 ]{1,24})$/
  const RECEIVABLE_FILTER_RE =
    /(?:me\s+debe|me\s+deben|cobro\s+de|cobrar(?:le)?\s+a|prest[eo]\s+a)\s+(?:el\s+|la\s+)?([a-z0-9][a-z0-9 ]{1,24})$/
  const DEBT_FILTER_NOISE = new Set([
    'deuda',
    'deudas',
    'tarjeta',
    'tarjetas',
    'cuota',
    'cuotas',
    'todo',
    'todos',
    'mes',
    'hoy',
    'total',
    'pagar',
    'plata',
    'dinero',
    'ahora',
    'actualmente',
    'pendiente',
    'pendientes',
    'saldo',
  ])
  const RECEIVABLE_FILTER_NOISE = new Set([
    'alguien',
    'gente',
    'todos',
    'todo',
    'plata',
    'dinero',
    'mes',
    'hoy',
    'ayer',
    'ahora',
    'actualmente',
    'cobrar',
    'cobro',
    'cobros',
  ])

  function cleanExtractedEntity(
    raw: string | undefined,
    noise: ReadonlySet<string>,
  ): string | undefined {
    if (!raw) return undefined
    let cleaned = raw.trim().replace(TRAILING_ENTITY_PERIOD_RE, '').trim()
    cleaned = cleaned.replace(/^(?:la|el|mi|mis|de|del|en|con|a)\s+/g, '').trim()
    if (cleaned.length < 2 || noise.has(cleaned)) return undefined
    const tokens = cleaned.split(/\s+/)
    if (tokens.every((token) => noise.has(token))) return undefined
    return cleaned
  }

  function extractDebtFilter(normalized: string): string | undefined {
    const match = DEBT_FILTER_RE.exec(normalized)
    return cleanExtractedEntity(match?.[1], DEBT_FILTER_NOISE)
  }

  function extractReceivableFilter(normalized: string): string | undefined {
    const match = RECEIVABLE_FILTER_RE.exec(normalized)
    return cleanExtractedEntity(match?.[1], RECEIVABLE_FILTER_NOISE)
  }

  const merchantEntity =
    explicitCategory === undefined &&
    (kind === 'movements' || kind === 'events' || kind === 'upcoming')
      ? entities.categories.find((item) => MERCHANT_CATEGORY_ALIASES.has(item.alias))
      : undefined
  const debtNameFilter =
    whatIf === null && kind === 'debts' ? extractDebtFilter(normalized) : undefined
  const receivableSearchFilter =
    whatIf === null && kind === 'receivables' ? extractReceivableFilter(normalized) : undefined
  const search = merchantEntity?.alias ?? receivableSearchFilter
  const sourceFilter = whatIf === null ? extractSourceFilter(normalized) : undefined
  const excludeCategory = whatIf === null ? extractExcludeCategory(normalized) : undefined
  const rawCategory = merchantEntity
    ? undefined
    : (explicitCategory ?? entities.categories[0]?.category)
  const category =
    rawCategory !== undefined &&
    excludeCategory !== undefined &&
    rawCategory.toLowerCase() === excludeCategory.toLowerCase()
      ? undefined
      : rawCategory
  // A bare category noun ("comida") names expense movements of that
  // category (or income for the Ingresos category), never a net clarify.
  const bareCategoryMovementKind =
    isBareEntityQuery && kind === 'movements' && category !== undefined
      ? category.toLowerCase() === 'ingresos'
        ? ('income' as const)
        : ('expense' as const)
      : undefined
  const movementKind =
    measure === 'largest_expense' || topLimit !== undefined
      ? 'expense'
      : (detectedMovementKind ?? bareCategoryMovementKind)
  // movementKind only feeds movement-consuming builders (movements,
  // breakdown, trend, events, upcoming). Carrying it on debts/balance/
  // yields/... specs would leak an expense verb ("debo", "llevo") into
  // answers that ignore it and change their serialized query.
  const movementKindApplies =
    kind === 'movements' ||
    kind === 'breakdown' ||
    kind === 'trend' ||
    kind === 'events' ||
    kind === 'upcoming'
  const pocketId = entities.pockets[0]?.pocketId
  const scope = detectScope(kind, normalized, defaultScope)
  const comparison = isIncomeVsExpense ? {} : explicitComparisonPeriods(normalized, todayISO)
  const comparePreviousPhrase =
    !isIncomeVsExpense &&
    comparison.comparePeriod === undefined &&
    /\b(?:compara(?:r)?\b.*\b(?:pasado|anterior)|mas o menos que (?:el |la )?(?:mes|semana|quincena|ano) (?:pasad[oa]|anterior))\b/.test(
      normalized,
    )
  const period = comparison.period ?? resolvePeriod(kind, normalized, todayISO, horizonDays)
  const grouping = detectGrouping(normalized, kind)
  const explicitNet = hasAnyPhrase(normalized, NET_MARKERS) ? true : undefined

  const affordabilityAmount = isAffordability
    ? (() => {
        const entity = entities.amounts.find((item) => !item.ambiguous) ?? entities.amounts[0]
        if (!entity) return undefined
        const value = Math.round(entity.ambiguous ? entity.value * 1_000 : entity.value)
        return Number.isFinite(value) && value > 0 ? value : undefined
      })()
    : undefined

  return {
    kind,
    ...(kind === 'safe_to_spend' && asksForDailySpending(normalized)
      ? { dailySpending: true }
      : {}),
    ...(period !== undefined ? { period } : {}),
    ...(movementKind !== undefined && movementKindApplies ? { movementKind } : {}),
    ...(category !== undefined ? { category } : {}),
    ...(search !== undefined ? { search } : {}),
    ...(pocketId !== undefined ? { pocketId } : {}),
    ...(horizonDays !== undefined || kind === 'upcoming' ? { horizonDays: horizonDays ?? 30 } : {}),
    grouping,
    ...(amountBounds.minAmount !== undefined ? { minAmount: amountBounds.minAmount } : {}),
    ...(amountBounds.maxAmount !== undefined ? { maxAmount: amountBounds.maxAmount } : {}),
    ...(topLimit !== undefined ? { limit: topLimit.limit, sortBy: topLimit.sortBy } : {}),
    ...(sourceFilter !== undefined ? { sourceFilter } : {}),
    ...(excludeCategory !== undefined ? { excludeCategory } : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(explicitNet !== undefined ? { explicitNet } : {}),
    ...(measure !== undefined ? { measure } : {}),
    ...(comparePreviousPhrase ? { compare: 'previous_period' as const } : {}),
    ...(comparison.comparePeriod !== undefined ? { comparePeriod: comparison.comparePeriod } : {}),
    ...(affordabilityAmount !== undefined ? { whatIfAmount: affordabilityAmount } : {}),
    ...(debtNameFilter !== undefined && whatIf === null ? { debtName: debtNameFilter } : {}),
    ...(whatIf !== null
      ? {
          whatIfAmount: whatIf.amount,
          hypotheticalAmount: whatIf.amount,
          whatIfMode: whatIf.mode,
          hypotheticalMode: whatIf.mode,
          ...(whatIf.debtName !== undefined ? { debtName: whatIf.debtName } : {}),
        }
      : {}),
  }
}
