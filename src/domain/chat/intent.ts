import { OPERATING_POCKET_ID } from '../pockets'
import { hasAnyPhrase } from './lexicon'
import {
  isAffirmativeSi,
  type NormalizedToken,
  normalizeText,
  tokenizeNormalized,
} from './normalize'
import { isFutureProjection } from './query/projectionText'
import { isSavingsRequest } from './query/savingsQueries'
import {
  AVERAGE_DAILY_MARKERS,
  BALANCE_DIRECT_MARKERS,
  BUDGET_MARKERS,
  DEBT_QUERY_ONLY_MARKERS,
  DIRECT_INSIGHT_QUERY_MARKERS,
  hasPeriodOnlyNumbers,
  INBOX_MARKERS,
  LARGEST_EXPENSE_MARKERS,
  PAYROLL_MARKERS,
  RECEIPT_MARKERS,
  RECEIVABLE_DIRECT_MARKERS,
  SAFE_TO_SPEND_MARKERS,
  UPCOMING_MARKERS,
  YIELD_MARKERS,
} from './query/signals'
import type { ChatIntent, ParsedEntities } from './types'

export type IntentReason =
  | 'bare_query'
  | 'debt'
  | 'receivable'
  | 'query_balance'
  | 'query_projection'
  | 'query_debts'
  | 'query_receivables'
  | 'query_inbox'
  | 'query_receipts'
  | 'query_upcoming'
  | 'query_movements'
  | 'transfer'
  | 'explicit_kind_and_amount'
  | 'kind_without_amount'
  | 'amount_without_kind'
  | 'content_only'
  | 'negated'
  | 'hypothetical'
  | 'hypothetical_query'
  | 'copilot_query'
  | 'conversational'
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
  'en que se me esta yendo',
  'donde se me va',
  'en que se me va',
  'en que se va mi plata',
  'en que se me va la plata',
  'cual fue',
  'cual es',
  'cuales son',
  'cuales fueron',
  'donde gaste',
  'como me va',
  'muestrame',
  'muestra mis',
  'lista de gastos',
  'lista de ingresos',
  'lista de movimientos',
  'detalle de gastos',
  'detalle de ingresos',
  'detalle de movimientos',
  'ver movimientos',
  'ver mis movimientos',
  'ver los movimientos',
  'ver gastos',
  'ver mis gastos',
  'que gastos tuve',
  'que compras hice',
  'que movimientos tuve',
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
  'evolucionado',
  'han evolucionado',
  'compara',
  'comparar',
  'vs',
  'versus',
  'mas o menos que',
  'se me vence',
  'se vencen',
  'me vence',
  'me vencen',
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
  'cuanto vale',
  'cuanto cuesta',
  'que vale',
  'que cuesta',
  'en que categoria',
  'que categoria',
  'en que va',
  'en que estado va',
  'cmo voy',
  'cmo ando',
  'en q se me fue',
  'en q gaste',
  'q tengo q pagar',
  'q debo pagar',
  'k debo pagar',
  'k tengo q pagar',
  'q me queda',
  'que me queda',
  'cuanto me keda',
  'cuanto tngo',
  'tngo libre',
  'cuanto puedo gastar',
  'puedo gastar',
  'puedo comprar',
  'cuando puedo comprar',
  'cuando podria comprar',
  'cuando me alcanza',
  'patrimonio',
  'situacion financiera',
  'radiografia financiera',
  'deuda mas cara',
  'mas interes',
  'tasas de interes',
  'compara mis tasas',
  'comparar tasas',
  'comparacion de tasas',
  'se reparte mi salario',
  'se reparte mi ingreso',
  'distribucion de mi salario',
  'distribucion mensual del salario',
  'distribucion mensual del ingreso',
  'distribucion de mis ingresos',
  'me alcanza para',
  'me alcanzan',
] as const

const BALANCE_MARKERS = [
  'cuanto tengo',
  'cuanto hay',
  'cuanta plata tengo',
  'cuanta plata me queda',
  'cuanto me queda',
  'cuanto me keda',
  'cuanto tngo libre',
  'tngo libre',
  'saldo',
  'plata libre',
  'cuanto puedo gastar',
  'puedo gastar',
  'q me queda',
  'que me queda',
] as const
const PROJECTION_MARKERS = [
  'como voy',
  'cmo voy',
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
  'como me va',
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
  'cuanto preste',
  'cuanta plata preste',
  'cuanto he prestado',
  'por cobrar',
  'cuentas por cobrar',
  'cobros',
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
  balance: 'query_balance',
  proyeccion: 'query_projection',
  grafica: 'query_projection',
  resumen: 'query_projection',
  // Copilot bare nouns: briefing/status reads, not movement drafts.
  briefing: 'query_projection',
  'resumen quincena': 'query_projection',
  prestaciones: 'query_projection',
  meta: 'query_projection',
  metas: 'query_projection',
  presupuesto: 'query_movements',
  presupuestos: 'query_movements',
  bandeja: 'query_inbox',
  pendientes: 'query_upcoming',
  pagos: 'query_upcoming',
  deben: 'query_receivables',
  debes: 'query_receivables',
  'quien debe': 'query_receivables',
  'quien tiene': 'query_receivables',
  cobrar: 'query_receivables',
  cobros: 'query_receivables',
  comida: 'query_movements',
  transporte: 'query_movements',
  bolsillos: 'query_balance',
  bolsillo: 'query_balance',
  'plata libre': 'query_balance',
  categoria: 'query_movements',
}

function bareQueryIntent(text: string, tokens?: readonly NormalizedToken[]): ChatIntent | null {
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
  /\b(?:no\s+(?:me\s+)?(?:(?:han|hayan)\s+)?(?:gaste|gasto|pague|pago|compre|compro|recibi|cobre|vendi|gane|ingrese|saque|abone|transferi|pase|preste|debo|consignaron|pasaron|transfirieron|devolvieron|giraron|reembolsaron|debieron|acreditaron|pagaron|consignado|pasado|transferido|devuelto|girado|reembolsado|acreditado|pagado)|no\s+(?:los|las|lo|la)\s+(?:compre|pague|gaste)|casi\s+(?:me\s+)?(?:gasto|compro|pago|pierdo))\b/

export function isNegatedMovement(text: string): boolean {
  return (
    NEGATED_MOVEMENT_RE.test(text) ||
    /\b(?:no|nunca|tampoco) (?:le |me )?(?:pague|pago|abone|abono|devolvio|devolvi|cancele|cancelo|reintegro|complete)\b/.test(
      text,
    ) ||
    /\bno (?:lo )?(?:registres|anotes|guardes)\b/.test(text)
  )
}

// "3 cuotas de 100k de la tarjeta" states a debt in installments, not a movement.
const CUOTA_DEBT_RE = /\b\d+\s+cuotas?\s+de\b/

// Hypotheticals never execute: "si gasto ...", "voy a poder pagar ...",
// "tengo plata para ..." describe a scenario, not a recorded movement.
const HYPOTHETICAL_RE =
  /\b(?:si\s+(?:me\s+)?(?:puedo\s+)?(?:gasto|gaste|pago|pague|pagar|compro|compre|comprar|tengo|recibo)|voy\s+a\s+poder\s+(?:pagar|gastar|comprar)|tengo\s+(?:(?:plata|dinero)\s+para|con\s+que\b))\b/

// Copilot status reads that are not interrogative enough for the generic
// query lane ("como va mi meta", "como va mi presupuesto de comida").
const COPILOT_QUERY_RE =
  /\b(?:como\s+va\s+(?:mi\s+|la\s+|el\s+|esta\s+|este\s+)?(?:meta|presupuesto|quincena|mes)|cuanto\s+me\s+falta\s+para\s+la\s+meta|progreso\s+de\s+(?:mi\s+|la\s+)?meta)\b/

// Hypothetical phrasing that carries an amount the copilot can simulate.
const HYPOTHETICAL_QUERY_RE =
  /\b(?:si\s+(?:me\s+)?(?:puedo\s+)?(?:gasto|gaste|pago|pagas|pague|pagar|pagan|compro|compras|compre|tengo|recibo|recibes|consignan|llegan|abono|abonas)|me\s+alcanza(?:n)?\s+(?:si|para)|puedo\s+comprar|que\s+pasa\s+si|y\s+si\s+(?:gasto|pago|compro|recibo|abono))\b/

// "me pagaron ya" without an amount asks whether the payment landed.
const PAID_ALREADY_QUESTION_RE = /(?:^|\s)(?:me\s+pagaron\s+ya|ya\s+me\s+pagaron)\s*$/

const NON_POCKET_TRANSFER_RE =
  /\b(?:le\s+(?:pase|pasa|transferi|transfiero|transfiere)|pase\s+por|comprando|gastando|pagando|(?:por|en)\s+(?:nequi|daviplata|breb|pse|efecty)|(?:opciones|consejos|ideas|tips)\s+(?:de|para)\s+ahorr\w*)\b/
const CONVERSATIONAL_OR_HELP_RE =
  /^(?:hola|buenos dias|buenas tardes|buenas noches|hey|buenas|gracias|muchas gracias|ayuda|como (?:registro|agrego|anoto|creo|funciona|uso|hago))\b/

// Only an article followed by a pocket word is a pocket destination; "a la
// mamá" (a person with an article) must read as a person transfer.
const PERSON_TRANSFER_TARGET_RE =
  /\b(?:pase|pasa|pasar|transferi|transfiere|transferir|transfiero|movi)\b[\s\S]*\ba\s+(?!(?:la|el|las|los|mi|mis)\s+(?:cuenta\s+)?(?:remunerad[ao]|operativ[ao]|ahorros?|alcancia)\b|ahorros?\b|remunerad[ao]\b|operativ[ao]\b|alcancia\b)[a-z]+/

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
  'que debo pagar',
  'cuanto debo pagar',
  'cuanta debo pagar',
  'q debo pagar',
  'k debo pagar',
  'k tengo q pagar',
  'q tengo q pagar',
] as const

const PAYMENT_PENDING_MARKERS = [
  'tengo que pagar',
  'que tengo que pagar',
  'cuanto tengo que pagar',
  'cuanta tengo que pagar',
  'por pagar',
  'pendiente',
  'pendientes',
  'que debo pagar',
  'cuanto debo pagar',
  'cuanta debo pagar',
  'q tengo q pagar',
  'q debo pagar',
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
  // Pending-triage nouns win over money markers: "mensaje pendiente" is the
  // inbox, not a pending payment.
  if (hasAnyPhrase(text, INBOX_MARKERS)) {
    return { intent: 'query_inbox', confidence: 0.85, reason: 'query_inbox' }
  }
  if (hasAnyPhrase(text, RECEIPT_MARKERS)) {
    return { intent: 'query_receipts', confidence: 0.85, reason: 'query_receipts' }
  }
  // Movement insights, budgets, payroll and yields beat debt keyword matches
  // so phrases like "mayor gasto con tarjeta" are not hijacked by "tarjeta".
  if (
    hasAnyPhrase(text, LARGEST_EXPENSE_MARKERS) ||
    hasAnyPhrase(text, AVERAGE_DAILY_MARKERS) ||
    hasAnyPhrase(text, BUDGET_MARKERS) ||
    hasAnyPhrase(text, PAYROLL_MARKERS) ||
    hasAnyPhrase(text, YIELD_MARKERS)
  ) {
    return { intent: 'query_movements', confidence: 0.8, reason: 'query_movements' }
  }
  // "cuánto tengo que pagar" contains "cuánto tengo" but asks about payments,
  // so the balance marker must not swallow it.
  if (
    (hasAnyPhrase(text, BALANCE_MARKERS) ||
      hasAnyPhrase(text, SAFE_TO_SPEND_MARKERS) ||
      hasAnyPhrase(text, BALANCE_DIRECT_MARKERS)) &&
    !hasAnyPhrase(text, PAYMENT_PENDING_MARKERS)
  ) {
    return { intent: 'query_balance', confidence: 0.85, reason: 'query_balance' }
  }
  if (hasAnyPhrase(text, RECEIVABLE_MARKERS) || hasAnyPhrase(text, RECEIVABLE_DIRECT_MARKERS)) {
    return { intent: 'query_receivables', confidence: 0.85, reason: 'query_receivables' }
  }
  if (hasAnyPhrase(text, DEBT_MARKERS) || hasAnyPhrase(text, DEBT_QUERY_ONLY_MARKERS)) {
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

export interface ClassifyIntentOptions {
  /** Raw input ended in "?" (or opened with "¿"): a question, never a draft. */
  isQuestion?: boolean
  /** Raw user text, used to recover the "?" that normalization strips. */
  rawText?: string
}

function hasQuestionMark(text: string, options?: ClassifyIntentOptions): boolean {
  if (options?.isQuestion === true) return true
  const raw = options?.rawText ?? text
  const trimmed = raw.trim()
  return trimmed.endsWith('?') || raw.includes('¿')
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
  options?: ClassifyIntentOptions,
): IntentDecision {
  if (text.trim() === '' || text.replace(/[?¿]/g, '').trim() === '') {
    return { intent: 'unknown', confidence: 0, reason: 'empty' }
  }

  if (isFutureProjection(text)) {
    return { intent: 'query_projection', confidence: 0.8, reason: 'query_projection' }
  }

  // A trailing "?" in the raw input turns even a payment verb into a question
  // ("pagué el arriendo?" asks; "pagué el arriendo" pays). Normalization
  // strips the mark, so parse.ts forwards it through options.
  const isQuestion = hasQuestionMark(text, options)
  // «Cuánto debo apartar» asks for a savings plan, not outstanding debt.
  if ((isQuestion || entities.amounts.length === 0) && isSavingsRequest(text)) {
    return { intent: 'query_movements', confidence: 0.8, reason: 'query_movements' }
  }
  if (isQuestion) {
    const query = firstQueryIntent(text)
    if (query) return query
    return { intent: 'query_movements', confidence: 0.75, reason: 'query_movements' }
  }

  if (!isInterrogative(text) && isNegatedMovement(text)) {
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

  // Plural movement nouns paired with a date/period range ("gastos del 5 al 12",
  // "gastos últimos 15 días") are queries, not registrations with day numbers as amounts.
  if (
    /^(?:mis\s+|los\s+)?(?:gastos|ingresos|movimientos)\b/.test(text) &&
    (!hasAmount || hasPeriodOnlyNumbers(text, entities.amounts))
  ) {
    return { intent: 'query_movements', confidence: 0.75, reason: 'query_movements' }
  }

  // A stated debt/receivable with an amount and no question word is a draft,
  // not a query. "debo pagar el arriendo" has no amount, so it never reaches
  // here and keeps falling through to a movement draft.
  if (hasAmount && !hasKind) {
    if (CUOTA_DEBT_RE.test(text) && !hasAnyPhrase(text, DEBT_QUESTION_MARKERS)) {
      return { intent: 'create_debt', confidence: 0.7, reason: 'debt' }
    }
    if (RECEIVABLE_STATEMENT_RE.test(text) && !hasAnyPhrase(text, RECEIVABLE_QUESTION_MARKERS)) {
      return { intent: 'create_receivable', confidence: 0.7, reason: 'receivable' }
    }
    if (hasAnyPhrase(text, DEBT_CREATE_MARKERS) && !hasAnyPhrase(text, DEBT_QUESTION_MARKERS)) {
      return { intent: 'create_debt', confidence: 0.7, reason: 'debt' }
    }
  }

  const FILTERED_MOVEMENT_QUERY_RE =
    /\b(?:top\s+\d{1,2}|(?:los\s+|mis\s+)?\d{1,2}\s+(?:gastos|movimientos|compras)\s+(?:mas\s+grandes|mayores)|(?:gastos|movimientos|compras|pagos|ingresos)\s+(?:mayores?|menores?|mas\s+de|menos\s+de|por\s+encima\s+de|por\s+debajo\s+de|arriba\s+de|abajo\s+de|sobre|hasta)\s+(?:a\s+)?\$?\d[\d.,]*(?:\s*(?:k|mil|m|mm|millon(?:es)?|lucas?|palos?))?)\b/

  if (!isBarePaymentCommitment(text) && FILTERED_MOVEMENT_QUERY_RE.test(text)) {
    return { intent: 'query_movements', confidence: 0.85, reason: 'query_movements' }
  }

  if (!isBarePaymentCommitment(text) && isInterrogative(text)) {
    const query = firstQueryIntent(text)
    if (query) return query
    return { intent: 'query_movements', confidence: 0.75, reason: 'query_movements' }
  }

  if (
    (!hasAmount || hasPeriodOnlyNumbers(text, entities.amounts)) &&
    !isBarePaymentCommitment(text) &&
    hasAnyPhrase(text, DIRECT_INSIGHT_QUERY_MARKERS)
  ) {
    const query = firstQueryIntent(text)
    if (query) return query
    return { intent: 'query_movements', confidence: 0.8, reason: 'query_movements' }
  }

  if (COPILOT_QUERY_RE.test(text)) {
    return { intent: 'query_projection', confidence: 0.8, reason: 'copilot_query' }
  }

  if (!hasAmount && PAID_ALREADY_QUESTION_RE.test(text)) {
    return { intent: 'query_movements', confidence: 0.75, reason: 'query_movements' }
  }

  // Affirmative "sí gasté…" (tilde in the raw text, or a past-tense
  // recording verb right after a leading "si" with no question/consequence)
  // registers the movement; only a real conditional is a what-if.
  const affirmativeSi = isAffirmativeSi(options?.rawText ?? text, text)

  // A hypothetical WITH an amount is answerable (what-if simulation), so it
  // routes to the query lane where parseQuerySpec builds the simulation.
  // Amount-less hypotheticals keep the unknown reading below.
  if (hasAmount && !affirmativeSi && HYPOTHETICAL_QUERY_RE.test(text)) {
    return { intent: 'query_projection', confidence: 0.8, reason: 'hypothetical_query' }
  }

  if (!affirmativeSi && HYPOTHETICAL_RE.test(text)) {
    return { intent: 'unknown', confidence: 0, reason: 'hypothetical' }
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
  if (!hasAmount && !hasKind && CONVERSATIONAL_OR_HELP_RE.test(text.trim())) {
    return { intent: 'unknown', confidence: 0, reason: 'conversational' }
  }
  if (entities.contentTokens.length > 0 || entities.categories.length > 0) {
    return { intent: 'create_movement', confidence: 0.45, reason: 'content_only' }
  }

  return { intent: 'unknown', confidence: 0, reason: 'empty' }
}
