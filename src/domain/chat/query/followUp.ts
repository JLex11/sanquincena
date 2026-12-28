import type { Pocket } from '../../types'
import { parseAmounts } from '../amounts'
import {
  findCategories,
  findPockets,
  hasAnyPhrase,
  isStopword,
  MERCHANT_CATEGORY_ALIASES,
  scanCategoryEntities,
} from '../lexicon'
import type { NormalizedToken } from '../normalize'
import { normalizeText, tokenizeNormalized } from '../normalize'
import { segmentGluedText } from '../segment'
import type { CategoryEntity, PocketEntity, TextSpan } from '../types'
import { parseQueryPeriod } from './period'
import { parseSavingsQuery, vehicleExpenseName } from './savingsQueries'
import type { QueryKind, QueryPeriod, QueryScope, QuerySpec } from './types'

const FOLLOW_UP_KINDS: ReadonlySet<QueryKind> = new Set<QueryKind>([
  'movements',
  'breakdown',
  'trend',
  'events',
  'upcoming',
])

const REGISTRATION_VERBS: ReadonlySet<string> = new Set<string>([
  'gaste',
  'gastar',
  'pague',
  'pagar',
  'compre',
  'comprar',
  'recibi',
  'recibir',
  'ingrese',
  'ingresar',
  'cobre',
  'cobrar',
  'anota',
  'anotar',
  'registra',
  'registrar',
  'agrega',
  'agregar',
  'crea',
  'crear',
  'vendi',
  'gane',
  'saque',
  'abone',
])

const REGISTRATION_PHRASES = ['me llego', 'me pagaron'] as const

// A full question is not a follow-up. The kind words (gráfica, tendencia,
// mensual, evolución, por mes) are deliberately absent: they are valid patches.
const STRONG_QUERY_MARKERS = [
  'cuanto',
  'cuanta',
  'cuantos',
  'cuantas',
  'como voy',
  'que pagos',
  'que viene',
  'que vienen',
  'debo',
  'saldo',
  'quien',
  'cuando',
  'proyeccion',
  'presupuesto',
] as const

// Longest first so "compara lo" is removed as a unit when segmentation has
// already split "compáralo".
const COMPARISON_MARKERS = [
  'compara lo',
  'comparalo',
  'comparacion',
  'comparado',
  'comparar',
  'compara',
  'frente al',
  'frente a',
  'versus',
  'vs',
  'contra',
] as const

const PREVIOUS_PERIOD_PHRASES = [
  'mes anterior',
  'mes pasado',
  'periodo anterior',
  'semana pasada',
  'quincena pasada',
  'quincena anterior',
] as const

const SAME_PERIOD_LAST_YEAR_PHRASES = [
  'mismo mes del ano pasado',
  'mismo periodo del ano pasado',
  'ano pasado',
] as const

const INCOME_KIND_TOKENS = ['ingreso', 'ingresos', 'sueldo', 'salario', 'nomina', 'prima'] as const

const EXPENSE_KIND_TOKENS = ['gasto', 'gastos', 'compra', 'compras'] as const

const MOVEMENT_KIND_TOKENS: ReadonlySet<string> = new Set<string>([
  ...INCOME_KIND_TOKENS,
  ...EXPENSE_KIND_TOKENS,
])

const PAID_MARKERS = ['solo lo pagado', 'solo pagado', 'solo pagados', 'pagado', 'pagados'] as const

const ALL_MARKERS = [
  'incluye pendientes',
  'incluir pendientes',
  'incluyendo pendientes',
  'con pendientes',
] as const

// "y los pendientes" reads as "the registered plan", while "incluye
// pendientes" means both sources. Keep that documented distinction.
const REGISTERED_MARKERS = [
  'y los pendientes',
  'solo pendientes',
  'solo lo registrado',
  'solo registrado',
  'registrado',
  'registrados',
  'anotado',
  'anotados',
] as const

const BREAKDOWN_MARKERS = [
  'desglose',
  'desglosado',
  'por categoria',
  'por categorias',
  'en categorias',
] as const

const MOVEMENTS_MARKERS = ['solo el total', 'ver total', 'ver resumen', 'resumen'] as const

const EVENT_MARKERS = [
  'muestrame los movimientos',
  'muestrame movimientos',
  'ver movimientos',
  'los movimientos',
  'lista de movimientos',
  'detalle de movimientos',
  'ver lista',
  'en lista',
  'lista',
] as const

const TREND_MARKERS = [
  'grafica',
  'grafico',
  'tendencia',
  'por mes',
  'mensual',
  'evolucion',
] as const

const UPCOMING_MARKERS = ['proximos pagos', 'pagos'] as const

const ARTICLES: ReadonlySet<string> = new Set<string>(['el', 'la', 'los', 'las'])

const PREPOSITIONS: ReadonlySet<string> = new Set<string>([
  'en',
  'de',
  'del',
  'por',
  'para',
  'con',
  'sobre',
  'desde',
  'hasta',
  'sin',
  'al',
])

const MONTH_WORDS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'setiembre',
  'octubre',
  'noviembre',
  'diciembre',
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'set',
  'oct',
  'nov',
  'dic',
] as const

// Everything a safe follow-up may say besides categories and pockets.
const FOLLOW_UP_WORDS: ReadonlySet<string> = new Set<string>([
  'y',
  'e',
  'o',
  'ahora',
  'mejor',
  'cambia',
  'cambiar',
  'entonces',
  'solo',
  'solamente',
  'tambien',
  'incluye',
  'incluir',
  'incluyendo',
  'con',
  'sin',
  'ver',
  'muestra',
  'muestrame',
  'mostrar',
  'mostrame',
  'detalle',
  'lista',
  'movimientos',
  'desglose',
  'desglosado',
  'categoria',
  'categorias',
  'total',
  'resumen',
  'grafica',
  'grafico',
  'graficas',
  'graficos',
  'tendencia',
  'evolucion',
  'mensual',
  'pagos',
  'proximo',
  'proxima',
  'proximos',
  'proximas',
  ...INCOME_KIND_TOKENS,
  ...EXPENSE_KIND_TOKENS,
  'pagado',
  'pagados',
  'pendiente',
  'pendientes',
  'registrado',
  'registrados',
  'anotado',
  'anotados',
  'hoy',
  'ayer',
  'manana',
  'anteayer',
  'antier',
  'finde',
  'fin',
  'hace',
  'quincena',
  'semana',
  'semanas',
  'mes',
  'meses',
  'ano',
  'anos',
  'periodo',
  'pasado',
  'pasada',
  'antepasado',
  'antepasada',
  'anterior',
  'previo',
  'previa',
  'este',
  'esta',
  'ultimo',
  'ultima',
  'ultimos',
  'ultimas',
  'mismo',
  'misma',
  'siguiente',
  'siguientes',
  'dia',
  'dias',
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
  'entre',
  'hasta',
  'al',
  'del',
  'desde',
  'historial',
  'siempre',
  'compara',
  'comparar',
  'comparado',
  'comparacion',
  'versus',
  'contra',
  'frente',
  ...MONTH_WORDS,
])

/**
 * Explicit comparison target against a named month: «compáralo con enero»,
 * «vs marzo», «comparado con marzo del año pasado». Returns the target
 * period plus the text with the whole target removed, so the month is not
 * also read as the new current period.
 */
function namedMonthComparisonTarget(
  text: string,
  todayISO: string,
): { period: QueryPeriod; strippedText: string } | null {
  const marker =
    /\b(?:comparalo|compara\s+lo|comparar|compara|versus|vs|contra|frente\s+(?:al|a))\b/.exec(text)
  if (marker === null) return null
  const afterMarker = marker.index + marker[0].length
  const rest = text.slice(afterMarker)
  const monthMatch = new RegExp('\\b(' + MONTH_WORDS.join('|') + ')\\b').exec(rest)
  if (monthMatch === null) return null
  const phrase = rest.slice(monthMatch.index).trim()
  const period = parseQueryPeriod(phrase, todayISO, 'past', true)
  if (period === null) return null
  // Everything from the comparison marker onward is the target; dropping it
  // keeps markers such as «compara lo» out of the vocabulary guard.
  const strippedText = text.slice(0, marker.index).replace(/\s+/g, ' ').trim()
  return { period, strippedText }
}
function normalizeFollowUp(text: string): string {
  return segmentGluedText(normalizeText(text).text)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const COMPARISON_STRIP_PHRASES = [
  ...COMPARISON_MARKERS,
  ...PREVIOUS_PERIOD_PHRASES,
  ...SAME_PERIOD_LAST_YEAR_PHRASES,
] as const

/** Compiled once: a follow-up used to build a dozen RegExp objects per call. */
const COMPARISON_STRIP_PATTERNS: ReadonlyArray<RegExp> = COMPARISON_STRIP_PHRASES.map(
  (phrase) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(phrase)}(?=$|[^a-z0-9])`, 'g'),
)

/** Removes whole-word phrases and collapses the remaining whitespace. */
function stripComparisonPhrases(text: string): string {
  let result = text
  for (const pattern of COMPARISON_STRIP_PATTERNS) {
    result = result.replace(pattern, '$1 ')
  }
  return result.replace(/\s+/g, ' ').trim()
}

const INCOME_KIND_SET: ReadonlySet<string> = new Set(INCOME_KIND_TOKENS)
const EXPENSE_KIND_SET: ReadonlySet<string> = new Set(EXPENSE_KIND_TOKENS)

function hasRegistrationVerb(text: string, tokens?: readonly NormalizedToken[]): boolean {
  for (const token of tokens ?? tokenizeNormalized(text)) {
    if (REGISTRATION_VERBS.has(token.text)) return true
  }
  return hasAnyPhrase(text, REGISTRATION_PHRASES)
}

function detectMovementKind(
  text: string,
  tokens?: readonly NormalizedToken[],
): 'income' | 'expense' | undefined {
  let income = false
  let expense = false
  for (const token of tokens ?? tokenizeNormalized(text)) {
    if (INCOME_KIND_SET.has(token.text)) income = true
    if (EXPENSE_KIND_SET.has(token.text)) expense = true
  }
  if (income && !expense) return 'income'
  if (expense && !income) return 'expense'
  return undefined
}

function detectScope(text: string): QueryScope | undefined {
  if (hasAnyPhrase(text, PAID_MARKERS)) return 'paid'
  if (hasAnyPhrase(text, ALL_MARKERS)) return 'all'
  if (hasAnyPhrase(text, REGISTERED_MARKERS)) return 'registered'
  return undefined
}

function detectKind(text: string): QueryKind | undefined {
  if (hasAnyPhrase(text, BREAKDOWN_MARKERS)) return 'breakdown'
  if (hasAnyPhrase(text, EVENT_MARKERS)) return 'events'
  if (hasAnyPhrase(text, TREND_MARKERS)) return 'trend'
  if (hasAnyPhrase(text, MOVEMENTS_MARKERS)) return 'movements'
  if (hasAnyPhrase(text, UPCOMING_MARKERS)) return 'upcoming'
  return undefined
}

function overlaps(span: TextSpan, other: TextSpan): boolean {
  return span.start < other.end && other.start < span.end
}

function overlapsAny(span: TextSpan, spans: readonly TextSpan[]): boolean {
  return spans.some((other) => overlaps(span, other))
}

function tokenIndexAt(tokens: readonly NormalizedToken[], index: number): number {
  return tokens.findIndex((token) => index >= token.start && index < token.end)
}

/**
 * A category is only safe when it reads as a filter: "en comida", "solo
 * transporte". "y el arriendo" and "compra pan" read as a new registration,
 * so their category is left unconsumed for the leftover guard to reject.
 */
function isSafeCategory(category: CategoryEntity, tokens: readonly NormalizedToken[]): boolean {
  const index = tokenIndexAt(tokens, category.start)
  if (index <= 0) return true

  const previous = tokens[index - 1]
  if (previous === undefined) return true
  if (MOVEMENT_KIND_TOKENS.has(previous.text)) return false
  if (!ARTICLES.has(previous.text)) return true

  const beforeArticle = tokens[index - 2]
  return beforeArticle !== undefined && PREPOSITIONS.has(beforeArticle.text)
}

function categoryWithoutMovementKind(
  categories: readonly CategoryEntity[],
  tokens: readonly NormalizedToken[],
): CategoryEntity[] {
  const movementSpans: TextSpan[] = tokens
    .filter((token) => MOVEMENT_KIND_TOKENS.has(token.text))
    .map((token) => ({ start: token.start, end: token.end }))

  return categories.filter(
    (category) => !overlapsAny(category, movementSpans) && isSafeCategory(category, tokens),
  )
}

function collectConsumed(
  categories: readonly CategoryEntity[],
  pockets: readonly PocketEntity[],
): TextSpan[] {
  return [
    ...categories.map((category) => ({ start: category.start, end: category.end })),
    ...pockets.map((pocket) => ({ start: pocket.start, end: pocket.end })),
  ]
}

function hasOnlyFollowUpVocabulary(
  consumed: readonly TextSpan[],
  tokens: readonly NormalizedToken[],
  allowPeriodNumbers = false,
): boolean {
  for (const token of tokens) {
    if (overlapsAny(token, consumed)) continue
    if (isStopword(token.text)) continue
    if (FOLLOW_UP_WORDS.has(token.text)) continue
    if (allowPeriodNumbers && /^\d{1,4}$/.test(token.text)) continue
    return false
  }
  return true
}

/**
 * Reads a short follow-up that patches the previous query, e.g. "y el mes
 * pasado", "solo lo pagado" or "compáralo con el mes anterior".
 *
 * Returns only the fields that change and never mutates `lastQuery`. Anything
 * that looks like a new registration or a full question returns null.
 */
export interface ParseFollowUpOptions {
  /** The text already went through normalizeText + segmentGluedText. */
  alreadyNormalized?: boolean
}

export function parseFollowUp(
  text: string,
  lastQuery: QuerySpec,
  todayISO: string,
  pockets?: readonly Pocket[],
  options?: ParseFollowUpOptions,
): Partial<QuerySpec> | null {
  const normalized = options?.alreadyNormalized ? text : normalizeFollowUp(text)
  if (normalized === '') return null
  if (lastQuery.kind === 'goals' || lastQuery.kind === 'vehicle') {
    const fragment = normalized.replace(/^y /, '')
    if (lastQuery.kind === 'vehicle') {
      if (
        lastQuery.vehicleView?.startsWith('spent_') &&
        /^(?:el |la |este |esta |en )?(?:mes pasado|mes|semana pasada|semana|quincena pasada|quincena|ayer|hoy)$/.test(
          fragment,
        )
      ) {
        const period = parseQueryPeriod(fragment, todayISO, 'current', true)
        if (period) return { vehicleView: 'spent_period', period }
      }
      // Preserve the question when switching documents, never swallow a new transaction.
      const expense = vehicleExpenseName(fragment)
      if (
        expense &&
        /^(?:el |la |las |los |para el |para la |del |de la )?(?:soat|tecno|(?:tecno|tecnico) ?mecanica|impuesto(?: vehicular)?|seguro|gasolina|parqueadero|mantenimiento|cambio de aceite|llantas|kit de arrastre|frenos)$/.test(
          fragment,
        )
      )
        return { vehicleExpense: expense }
      if (
        /^(?:cuando vence|cuanto (?:me falta|llevo|tengo ahorrado|debo apartar|debo aportar|he ahorrado)|por cobro)$/.test(
          fragment,
        )
      ) {
        const view = parseSavingsQuery(`${fragment} para mi moto`, todayISO)?.vehicleView
        if (view) return { vehicleView: view, period: undefined }
      }
    } else {
      if (
        /^(?:cuanto (?:me falta|llevo|tengo ahorrado|debo apartar|debo aportar|he ahorrado)|por cobro|como (?:la )?(?:alcanzo|logro|cumplo) antes|un cobro antes)$/.test(
          fragment,
        )
      ) {
        const view = parseSavingsQuery(`${fragment} para mi meta`, todayISO)?.goalView
        if (view) return { goalView: view }
      }
    }
    return null
  }
  if (!FOLLOW_UP_KINDS.has(lastQuery.kind)) return null
  const normalizedTokens = tokenizeNormalized(normalized)
  if (hasRegistrationVerb(normalized, normalizedTokens)) return null
  if (hasAnyPhrase(normalized, STRONG_QUERY_MARKERS)) return null

  const shortFragment = normalized.replace(/^(?:y|ahora)\s+/, '').trim()
  if (/^(?:por\s+comercios?|por\s+tiendas?|por\s+lugares?)$/.test(shortFragment)) {
    return {
      kind: 'breakdown',
      grouping: 'merchant',
      compare: undefined,
      ...(lastQuery.comparePeriod !== undefined ? { comparePeriod: undefined } : {}),
      ...(lastQuery.search !== undefined ? { search: undefined } : {}),
    }
  }
  if (/^por\s+categorias?$/.test(shortFragment) && lastQuery.grouping === 'merchant') {
    return {
      kind: 'breakdown',
      grouping: 'category',
      compare: undefined,
      ...(lastQuery.comparePeriod !== undefined ? { comparePeriod: undefined } : {}),
    }
  }
  const excludeMatch =
    /^(?:sin\s+contar|excepto|excluyendo)\s+(?:el\s+|la\s+|los\s+|las\s+)?([a-z]+)$/.exec(
      shortFragment,
    )
  if (excludeMatch) {
    const excluded = findCategories(excludeMatch[1]!)[0]?.category
    if (excluded) {
      return {
        excludeCategory: excluded,
        ...(lastQuery.category?.toLowerCase() === excluded.toLowerCase()
          ? { category: undefined }
          : {}),
      }
    }
  }
  if (
    lastQuery.excludeCategory !== undefined &&
    /^(?:incluyendo|con)\s+(?:todo|todas?)$/.test(shortFragment)
  ) {
    return { excludeCategory: undefined }
  }
  if (/^(?:solo\s+)?(?:los\s+|gastos\s+|pagos\s+)?(?:fijos?|recurrentes?)$/.test(shortFragment)) {
    return { sourceFilter: 'recurring' }
  }
  if (
    /^(?:solo\s+)?(?:los\s+|gastos\s+)?(?:puntuales?|hormiga|ocasionales?)$/.test(shortFragment)
  ) {
    return { sourceFilter: 'once' }
  }
  const topMatch = /^top\s+(\d{1,2})$/.exec(shortFragment)
  if (topMatch) {
    const parsedLimit = Number.parseInt(topMatch[1]!, 10)
    if (Number.isInteger(parsedLimit) && parsedLimit >= 1) {
      return {
        kind: 'events',
        limit: Math.min(20, parsedLimit),
        sortBy: 'amount',
        compare: undefined,
        ...(lastQuery.comparePeriod !== undefined ? { comparePeriod: undefined } : {}),
      }
    }
  }
  const minMatch =
    /^(?:solo\s+)?(?:mayores?|mas\s+de|por\s+encima\s+de|arriba\s+de|sobre)\s+(?:a\s+)?(\$?\d[\d.,]*(?:\s*(?:k|mil|m|mm|millon(?:es)?|lucas?|palos?))?)$/.exec(
      shortFragment,
    )
  if (minMatch) {
    const amount = parseAmounts(minMatch[1]!)[0]
    if (amount && amount.value > 0) {
      return {
        minAmount: Math.round(
          amount.ambiguous && amount.value < 1000 ? amount.value * 1_000 : amount.value,
        ),
      }
    }
  }
  const maxMatch =
    /^(?:solo\s+)?(?:menores?|menos\s+de|por\s+debajo\s+de|abajo\s+de|hasta)\s+(?:a\s+)?(\$?\d[\d.,]*(?:\s*(?:k|mil|m|mm|millon(?:es)?|lucas?|palos?))?)$/.exec(
      shortFragment,
    )
  if (maxMatch) {
    const amount = parseAmounts(maxMatch[1]!)[0]
    if (amount && amount.value > 0) {
      return {
        maxAmount: Math.round(
          amount.ambiguous && amount.value < 1000 ? amount.value * 1_000 : amount.value,
        ),
      }
    }
  }

  const amounts = parseAmounts(normalized)

  const hasComparison = hasAnyPhrase(normalized, COMPARISON_MARKERS)
  const compare = hasComparison
    ? hasAnyPhrase(normalized, SAME_PERIOD_LAST_YEAR_PHRASES)
      ? 'same_period_last_year'
      : hasAnyPhrase(normalized, PREVIOUS_PERIOD_PHRASES)
        ? 'previous_period'
        : undefined
    : undefined

  // Strip the comparison target before reading a period, so "compáralo con
  // el mes pasado" compares instead of replacing the current period.
  const namedTarget = hasComparison ? namedMonthComparisonTarget(normalized, todayISO) : null
  const stripped = namedTarget
    ? namedTarget.strippedText.replace(/\b(?:con|contra|versus|vs)\b/g, ' ')
    : hasComparison
      ? stripComparisonPhrases(normalized)
      : normalized

  const tokens = stripped === normalized ? normalizedTokens : tokenizeNormalized(stripped)
  const period =
    parseQueryPeriod(stripped, todayISO, lastQuery.period?.direction ?? 'current', true) ??
    undefined
  // Allow numeric tokens only when they belong to a parsed period ("últimos 15 días",
  // "del 5 al 12") and carry no currency/scale marker.
  const hasMoneyMarker = /\b(?:mil|k|millon(?:es)?|lucas?|pesos?|\$)\b/.test(normalized)
  const allowPeriodNumbers =
    period !== undefined &&
    !hasMoneyMarker &&
    amounts.every((amount) => amount.value <= 366 || (amount.value >= 2000 && amount.value <= 2100))
  if (amounts.length > 0 && !allowPeriodNumbers) return null
  const movementKind = detectMovementKind(stripped, tokens)
  const scope = detectScope(stripped)
  const kind = detectKind(stripped)

  const pocketEntities = findPockets(stripped, pockets)
  const scan = scanCategoryEntities(stripped, tokens)
  let categories = categoryWithoutMovementKind(scan.categories, tokens)
  categories = categories.filter((category) => !overlapsAny(category, pocketEntities))

  const merchantEntity = categories.find((item) => MERCHANT_CATEGORY_ALIASES.has(item.alias))
  const category = merchantEntity ? undefined : categories[0]?.category
  const pocketId = pocketEntities[0]?.pocketId

  if (
    !hasOnlyFollowUpVocabulary(
      collectConsumed(categories, pocketEntities),
      tokens,
      allowPeriodNumbers,
    )
  ) {
    return null
  }

  const patch: Partial<QuerySpec> = {}
  if (namedTarget !== null) patch.comparePeriod = namedTarget.period
  if (compare !== undefined) patch.compare = compare
  // Switching to a list or a chart leaves comparison mode: the user wants the
  // new view for the period, not two views compared.
  if (kind !== undefined && compare === undefined) {
    patch.compare = undefined
    if (lastQuery.comparePeriod !== undefined) patch.comparePeriod = undefined
  }
  if (period !== undefined) {
    patch.period = period
    if (compare === undefined && namedTarget === null) {
      if (lastQuery.compare !== undefined) patch.compare = undefined
      if (lastQuery.comparePeriod !== undefined) patch.comparePeriod = undefined
    }
  }
  if (movementKind !== undefined) patch.movementKind = movementKind
  if (scope !== undefined) patch.scope = scope
  if (merchantEntity !== undefined) {
    patch.search = merchantEntity.alias
    if (lastQuery.category !== undefined) patch.category = undefined
  } else if (category !== undefined) {
    patch.category = category
    if (lastQuery.search !== undefined) patch.search = undefined
  }
  const wantsAll = /\b(?:en total|todos|todas|general)\b/.test(stripped)
  if (lastQuery.search !== undefined && patch.search === undefined) {
    const switchedDirection =
      movementKind !== undefined &&
      lastQuery.movementKind !== undefined &&
      movementKind !== lastQuery.movementKind
    if (switchedDirection || wantsAll) patch.search = undefined
  }
  if (wantsAll) {
    if (lastQuery.minAmount !== undefined) patch.minAmount = undefined
    if (lastQuery.maxAmount !== undefined) patch.maxAmount = undefined
    if (lastQuery.limit !== undefined) patch.limit = undefined
    if (lastQuery.sortBy !== undefined) patch.sortBy = undefined
    if (lastQuery.sourceFilter !== undefined) patch.sourceFilter = undefined
    if (lastQuery.excludeCategory !== undefined) patch.excludeCategory = undefined
    if (lastQuery.pocketId !== undefined && pocketId === undefined) patch.pocketId = undefined
  }
  if (pocketId !== undefined) patch.pocketId = pocketId
  if (kind !== undefined) {
    patch.kind = kind
    if (kind === 'breakdown' && lastQuery.search !== undefined) patch.search = undefined
  }

  return Object.keys(patch).length > 0 ? patch : null
}
