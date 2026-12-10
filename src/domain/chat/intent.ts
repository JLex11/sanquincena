import { OPERATING_POCKET_ID } from '../pockets'
import { hasAnyPhrase } from './lexicon'
import { normalizeText, tokenizeNormalized, type NormalizedToken } from './normalize'
import type { ChatIntent, ParsedEntities } from './types'

export type IntentReason =
  | 'bare_query'
  | 'debt'
  | 'receivable'
  | 'query_balance'
  | 'query_projection'
  | 'query_debts'
  | 'query_receivables'
  | 'query_upcoming'
  | 'query_movements'
  | 'transfer'
  | 'explicit_kind_and_amount'
  | 'kind_without_amount'
  | 'amount_without_kind'
  | 'content_only'
  | 'negated'
  | 'empty'

export interface IntentDecision {
  intent: ChatIntent
  /** 0..1, confidence about the intent itself (not about the slots). */
  confidence: number
  reason: IntentReason
}

// Interrogative phrases turn a sentence into a query even if it also contains
// a kind and an amount ("cuanto gaste este mes").
const INTERROGATIVE_MARKERS = [
  'cuanto',
  'cuantos',
  'cuanta',
  'cuantas',
  'como voy',
  'como ando',
  'como quedo',
  'como quedaria',
  'me alcanza',
  'que pagos',
  'que me falta por pagar',
  'que falta por pagar',
  'me falta por pagar',
  'que viene',
  'que vienen',
  'debo',
  'a quien le debo',
  'me deben',
  'me debes',
  'quien tiene',
  'como gaste',
  'como se gasto',
  'en que gaste',
  'en que me gaste',
  'en que se me fue',
  'cual fue',
  'muestrame',
  'muestra mis',
  'cuanto llevo',
  'cuanta plata me queda',
  'cuanto me queda',
  'desglose',
  'desglosame',
  'por categoria',
  'por categorias',
  'como termino',
  'termino el mes',
  'como termina el mes',
  'pagos vienen',
  'que tengo que pagar',
  'cuanto tengo que pagar',
  'saldo',
  'proyeccion',
  'proyectado',
  'grafica',
  'resumen',
  'quien me debe',
  'cuando',
  'tendencia',
  'por mes',
  'mensual',
  'evolucion',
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

const BALANCE_MARKERS = [
  'cuanto tengo',
  'cuanto hay',
  'cuanta plata tengo',
  'cuanta plata me queda',
  'cuanto me queda',
  'saldo',
] as const
const PROJECTION_MARKERS = [
  'como voy',
  'como ando',
  'como quedo',
  'como quedaria',
  'me alcanza',
  'proyeccion',
  'proyectado',
  'grafica',
  'a fin de mes',
  'fin de mes',
  'como termino',
  'termino el mes',
  'como termina',
  'termina el mes',
] as const
const DEBT_MARKERS = [
  'cuanto debo',
  'a quien le debo',
  'deuda',
  'deudas',
  'tarjeta',
  'cuota',
] as const
const RECEIVABLE_MARKERS = [
  'me debe',
  'me deben',
  'me debes',
  'quien me debe',
  'quien tiene',
  'por cobrar',
] as const
const UPCOMING_MARKERS = [
  'que pagos',
  'que me falta por pagar',
  'que falta por pagar',
  'me falta por pagar',
  'proximos pagos',
  'proximo pago',
  'que viene',
  'que vienen',
  'pagos vienen',
  'que se viene',
] as const

// A bare noun is a query, not a half-filled movement. "gastos" asks for the
// list; "gasto" (singular) can still become a partial expense draft.
const BARE_IGNORE = new Set([
  'mi',
  'mis',
  'el',
  'la',
  'los',
  'las',
  'de',
  'del',
  'en',
  'por',
  'para',
  'un',
  'una',
  'unos',
  'unas',
  'este',
  'esta',
  'estos',
  'estas',
  'todos',
  'todas',
  'me',
  'mis',
])

const BARE_QUERIES: Record<string, ChatIntent> = {
  gastos: 'query_movements',
  ingresos: 'query_movements',
  movimientos: 'query_movements',
  movimiento: 'query_movements',
  rendimiento: 'query_movements',
  rendimientos: 'query_movements',
  deuda: 'query_debts',
  deudas: 'query_debts',
  prestamo: 'query_debts',
  prestamos: 'query_debts',
  credito: 'query_debts',
  creditos: 'query_debts',
  tarjeta: 'query_debts',
  tarjetas: 'query_debts',
  saldo: 'query_balance',
  proyeccion: 'query_projection',
  grafica: 'query_projection',
  resumen: 'query_projection',
  pagos: 'query_upcoming',
  deben: 'query_receivables',
  debes: 'query_receivables',
  'quien debe': 'query_receivables',
  'quien tiene': 'query_receivables',
  cobrar: 'query_receivables',
}

function bareQueryIntent(
  text: string,
  tokens?: readonly NormalizedToken[],
): ChatIntent | null {
  const bare = (tokens ?? tokenizeNormalized(normalizeText(text).text))
    .map((token) => token.text)
    .filter((word) => !BARE_IGNORE.has(word))
    .join(' ')
  return BARE_QUERIES[bare] ?? null
}

const DEBT_CREATE_MARKERS = [
  'debo',
  'deuda',
  'deudas',
  'prestamo',
  'prestamos',
  'credito',
  'creditos',
  'me fio',
  'me fiaron',
  'me prestaron',
  'me presto',
  'pedi prestado',
  'quede debiendo',
] as const

const RECEIVABLE_CREATE_MARKERS = ['prestar', 'preste', 'presto', 'fiar', 'fie', 'fio'] as const

// "debo 2 millones de la tarjeta" states a debt; "cuánto debo" asks. The verb
// "debo" is also an interrogative marker, so an amount plus the debt verb wins
// unless another question word is present.
const DEBT_QUESTION_MARKERS = INTERROGATIVE_MARKERS.filter((marker) => marker !== 'debo')

// "me deben 350 mil" states a receivable; "cuánto me deben" asks. The phrase
// "me deben" is both the verb and a query marker, so only real question words
// block the statement reading.
const RECEIVABLE_QUESTION_MARKERS = INTERROGATIVE_MARKERS.filter(
  (marker) => marker !== 'me deben' && marker !== 'me debes',
)
const RECEIVABLE_STATEMENT_RE = /\bme\s+(?:deben?|quedo\s+debiendo|quedaron\s+debiendo)\b/

const NEGATED_MOVEMENT_RE =
  /\b(?:no\s+(?:me\s+)?(?:gaste|gasto|pague|pago|compre|compro|recibi|cobre|vendi|gane|ingrese|saque|abone|transferi|pase|preste|debo)|no\s+(?:los|las|lo|la)\s+(?:compre|pague|gaste)|casi\s+(?:me\s+)?(?:gasto|compro|pago|pierdo))\b/

const NON_POCKET_TRANSFER_RE =
  /\b(?:le\s+(?:pase|pasa|transferi|transfiero|transfiere)|pase\s+por|comprando|gastando|pagando|(?:por|en)\s+(?:nequi|daviplata|breb|pse|efecty))\b/

const PERSON_TRANSFER_TARGET_RE =
  /\b(?:pase|pasa|pasar|transferi|transfiere|transferir|transfiero|movi)\b[\s\S]*\ba\s+(?!la\b|el\b|mi\b|mis\b|ahorros?\b|remunerad[ao]\b|operativ[ao]\b|alcancia\b)[a-z]+/

// "tengo que pagar el arriendo" describes a movement, not a query. Only an
// explicit interrogative ("cuánto tengo que pagar") is a query.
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

const PAYMENT_PENDING_MARKERS = [
  'tengo que pagar',
  'que tengo que pagar',
  'cuanto tengo que pagar',
  'cuanta tengo que pagar',
  'por pagar',
  'pendiente',
  'pendientes',
] as const

const TRANSFER_MARKERS = [
  'pase',
  'pasa',
  'transferi',
  'transfiere',
  'transferir',
  'transfiero',
  'transferencia',
  'pasar',
  'movi',
  // Withdrawing from a pocket is a transfer between pockets, not an expense:
  // "saca 100 mil de la remunerada".
  'saca',
  'sacar',
  'a la remunerada',
  'a la operativa',
  'desde la remunerada',
  'desde la operativa',
  'ahorro',
  'ahorros',
  'ahorrar',
  'ahorre',
  'ahorra',
] as const

function firstQueryIntent(text: string): IntentDecision | null {
  // "cuánto tengo que pagar" contains "cuánto tengo" but asks about payments,
  // so the balance marker must not swallow it.
  if (hasAnyPhrase(text, BALANCE_MARKERS) && !hasAnyPhrase(text, PAYMENT_PENDING_MARKERS)) {
    return { intent: 'query_balance', confidence: 0.85, reason: 'query_balance' }
  }
  if (hasAnyPhrase(text, RECEIVABLE_MARKERS)) {
    return { intent: 'query_receivables', confidence: 0.85, reason: 'query_receivables' }
  }
  if (hasAnyPhrase(text, DEBT_MARKERS)) {
    return { intent: 'query_debts', confidence: 0.8, reason: 'query_debts' }
  }
  if (hasAnyPhrase(text, UPCOMING_MARKERS)) {
    return { intent: 'query_upcoming', confidence: 0.8, reason: 'query_upcoming' }
  }
  if (hasAnyPhrase(text, PROJECTION_MARKERS)) {
    return { intent: 'query_projection', confidence: 0.8, reason: 'query_projection' }
  }
  if (hasAnyPhrase(text, PAYMENT_PENDING_MARKERS)) {
    return { intent: 'query_movements', confidence: 0.8, reason: 'query_movements' }
  }
  return null
}

function isInterrogative(text: string): boolean {
  return hasAnyPhrase(text, INTERROGATIVE_MARKERS)
}

function isBarePaymentCommitment(text: string): boolean {
  return (
    hasAnyPhrase(text, PAYMENT_COMMITMENT_MARKERS) && !hasAnyPhrase(text, PAYMENT_QUERY_MARKERS)
  )
}

/**
 * A user-named pocket can be the origin or the destination without any of the
 * legacy phrases ("desde Viaje", "a Ahorro"). The parsed pocket entity already
 * carries the real id, so dynamic names work while old aliases keep their
 * literal markers.
 */
const POCKET_DIRECTION_PREFIX_RE =
  /(?:^|[^a-z0-9])(?:desde|de|del|a|al|hacia|para)\s*(?:(?:la|el|los|las|mi|mis)\s*)?$/

function hasPocketDirectionMention(text: string, entities: ParsedEntities): boolean {
  return entities.pockets.some((pocket) => {
    // "en efectivo" or "de la operativa" name the pocket the money is already in.
    if (pocket.pocketId === OPERATING_POCKET_ID) return false
    return POCKET_DIRECTION_PREFIX_RE.test(text.slice(0, pocket.start))
  })
}

function isPocketTransfer(text: string, entities: ParsedEntities): boolean {
  if (entities.kind !== undefined) return false
  if (NON_POCKET_TRANSFER_RE.test(text)) return false
  const explicit = hasAnyPhrase(text, TRANSFER_MARKERS)
  const direction = hasPocketDirectionMention(text, entities)
  if (!explicit && !direction) return false
  if (entities.pockets.length === 0 && PERSON_TRANSFER_TARGET_RE.test(text)) return false
  return true
}

/**
 * Classifies the sentence from already-extracted entities. It is intentionally
 * deterministic and conservative: when in doubt it prefers creating a draft
 * the user can confirm, and never starts a money mutation on its own.
 */
export function classifyIntent(
  text: string,
  entities: ParsedEntities,
  tokens?: readonly NormalizedToken[],
): IntentDecision {
  if (text.trim() === '') {
    return { intent: 'unknown', confidence: 0, reason: 'empty' }
  }

  if (!isInterrogative(text) && NEGATED_MOVEMENT_RE.test(text)) {
    return { intent: 'unknown', confidence: 0, reason: 'negated' }
  }

  const hasAmount = entities.amounts.length > 0
  const hasKind = entities.kind !== undefined

  if (!hasAmount) {
    const bareQuery = bareQueryIntent(text, tokens)
    if (bareQuery) {
      return { intent: bareQuery, confidence: 0.75, reason: 'bare_query' }
    }
  }

  // A stated debt/receivable with an amount and no question word is a draft,
  // not a query. "debo pagar el arriendo" has no amount, so it never reaches
  // here and keeps falling through to a movement draft.
  if (hasAmount && !hasKind) {
    if (RECEIVABLE_STATEMENT_RE.test(text) && !hasAnyPhrase(text, RECEIVABLE_QUESTION_MARKERS)) {
      return { intent: 'create_receivable', confidence: 0.7, reason: 'receivable' }
    }
    if (hasAnyPhrase(text, DEBT_CREATE_MARKERS) && !hasAnyPhrase(text, DEBT_QUESTION_MARKERS)) {
      return { intent: 'create_debt', confidence: 0.7, reason: 'debt' }
    }
  }

  if (!isBarePaymentCommitment(text) && isInterrogative(text)) {
    const query = firstQueryIntent(text)
    if (query) return query
    return { intent: 'query_movements', confidence: 0.75, reason: 'query_movements' }
  }

  if (hasAmount && isPocketTransfer(text, entities)) {
    return { intent: 'transfer_pockets', confidence: 0.7, reason: 'transfer' }
  }

  if (hasAmount && !hasKind && hasAnyPhrase(text, DEBT_CREATE_MARKERS)) {
    return { intent: 'create_debt', confidence: 0.7, reason: 'debt' }
  }

  if (hasAmount && !hasKind && hasAnyPhrase(text, RECEIVABLE_CREATE_MARKERS)) {
    return { intent: 'create_receivable', confidence: 0.7, reason: 'receivable' }
  }

  if (hasKind && hasAmount) {
    return {
      intent: 'create_movement',
      confidence: 0.9,
      reason: 'explicit_kind_and_amount',
    }
  }
  if (hasKind) {
    return { intent: 'create_movement', confidence: 0.55, reason: 'kind_without_amount' }
  }
  if (hasAmount) {
    return { intent: 'create_movement', confidence: 0.6, reason: 'amount_without_kind' }
  }
  if (entities.contentTokens.length > 0 || entities.categories.length > 0) {
    return { intent: 'create_movement', confidence: 0.45, reason: 'content_only' }
  }

  return { intent: 'unknown', confidence: 0, reason: 'empty' }
}
