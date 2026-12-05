import { formatCOP } from '../format'
import type { PocketId } from '../types'
import { isStopword } from './lexicon'
import type { AmountEntity, ChatHandoff, ChatIntent, DateEntity, ParsedEntities } from './types'

/** Below this confidence the chat only answers; it does not offer a form. */
export const HANDOFF_MIN_CONFIDENCE = 0.5

export interface ChatHandoffInput {
  intent: ChatIntent
  /** Normalized text, already segmented by the parser. */
  text: string
  entities: ParsedEntities
  /** Title inferred by the parser, without the trailing entities. */
  title?: string
  /** 0..1 confidence about the intent itself. */
  confidence: number
}

// Intent verbs and nouns that name the action, not the concept behind it.
// Leaving them in the title would duplicate the card label ("Deuda … · Deuda").
const DEBT_NOISE: ReadonlySet<string> = new Set([
  'debo',
  'deuda',
  'deudas',
  'prestamo',
  'prestamos',
  'credito',
  'creditos',
  'nueva',
  'nuevo',
])

const RECEIVABLE_NOISE: ReadonlySet<string> = new Set([
  'debe',
  'deben',
  'preste',
  'presto',
  'presta',
  'prestar',
  'fie',
  'fio',
  'fiar',
  'prestamo',
  'prestamos',
  'nuevo',
  'nueva',
])

const RECEIVABLE_DEBTOR_RE = /\b(?:a|de)\s+([a-z]+)$/
// "me debe Laura 350 mil": the name sits between the verb and the amount.
const RECEIVABLE_INLINE_DEBTOR_RE = /\bme\s+deben?\s+([a-z]+)\b/

// The inline form can catch the action verb right before the amount
// ("me debe pagar 200 mil"); those words are not people.
const DEBTOR_REJECT: ReadonlySet<string> = new Set([
  'pagar',
  'pagarme',
  'devolver',
  'devolverme',
  'prestar',
  'prestarme',
  'entregar',
  'entregarme',
])

/**
 * Pick the amount a handoff should start with: the largest one whose scale is
 * unambiguous, or the first mention when every amount is ambiguous.
 */
function handoffAmount(amounts: readonly AmountEntity[]): number | undefined {
  if (amounts.length === 0) return undefined
  const unambiguous = amounts.filter((amount) => !amount.ambiguous)
  if (unambiguous.length === 0) return amounts[0]?.value
  return unambiguous.reduce((best, amount) => (amount.value > best.value ? amount : best)).value
}

function capitalizeFirst(value: string): string {
  if (value.length === 0) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}

/**
 * Remove the action words and stopwords from the parsed title, keeping only
 * the concept the user mentioned ("deuda de la tarjeta Nu" → "Tarjeta Nu").
 */
function cleanTitle(
  title: string | undefined,
  drop: ReadonlySet<string>,
  extraDrop: ReadonlySet<string> = new Set(),
): string | undefined {
  if (title === undefined) return undefined
  const tokens = title
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .filter((token) => {
      const folded = token.toLowerCase()
      return !isStopword(folded) && !drop.has(folded) && !extraDrop.has(folded)
    })
  if (tokens.length === 0) return undefined
  return capitalizeFirst(tokens.join(' '))
}

function overlapsDate(start: number, end: number, dates: readonly DateEntity[]): boolean {
  return dates.some((date) => start < date.end && date.start < end)
}

function isDebtorToken(token: string, start: number, dates: readonly DateEntity[]): boolean {
  if (isStopword(token) || DEBTOR_REJECT.has(token)) return false
  // "el 20 de diciembre" also ends in "de <word>"; that word is a date, not a debtor.
  return !overlapsDate(start, start + token.length, dates)
}

/**
 * The debtor usually closes the sentence ("presté 350 mil a Laura") or sits
 * between the verb and the amount ("me debe Laura 350 mil"). Only single words
 * are considered and stopwords are rejected, so "a la cena" does not become a
 * person.
 */
function extractDebtor(text: string, dates: readonly DateEntity[]): string | undefined {
  const ending = RECEIVABLE_DEBTOR_RE.exec(text)
  if (ending) {
    const token = ending[1]!
    const tokenStart = (ending.index ?? 0) + ending[0].lastIndexOf(token)
    if (isDebtorToken(token, tokenStart, dates)) return capitalizeFirst(token)
  }

  const inline = RECEIVABLE_INLINE_DEBTOR_RE.exec(text)
  if (inline) {
    const token = inline[1]!
    const tokenStart = (inline.index ?? 0) + inline[0].lastIndexOf(token)
    if (isDebtorToken(token, tokenStart, dates)) return capitalizeFirst(token)
  }

  return undefined
}

/**
 * "desde la remunerada", "de la remunerada" or "saca … remunerada" move money
 * out of the remunerated pocket. Everything else (including "a la remunerada")
 * starts in the operating pocket.
 */
function transferSource(text: string): PocketId {
  if (/\bdesde la remunerada\b/.test(text)) return 'remunerated'
  if (/\bde la remunerada\b/.test(text)) return 'remunerated'
  if (/\bsaca\b[\s\S]*\bremunerada\b/.test(text)) return 'remunerated'
  return 'operating'
}

function buildDebtHandoff(input: ChatHandoffInput, amount: number | undefined): ChatHandoff | null {
  const name = cleanTitle(input.title, DEBT_NOISE)
  if (amount === undefined && name === undefined) return null

  const amountLabel = amount !== undefined ? `Deuda ${formatCOP(amount)}` : 'Deuda'
  return {
    intent: 'create_debt',
    label: `${amountLabel}${name !== undefined ? ` · ${name}` : ''}`,
    prefill: {
      ...(name !== undefined ? { name } : {}),
      ...(amount !== undefined ? { balance: amount } : {}),
    },
  }
}

function buildReceivableHandoff(
  input: ChatHandoffInput,
  amount: number | undefined,
): ChatHandoff | null {
  const debtor = extractDebtor(input.text, input.entities.dates)
  const title = cleanTitle(
    input.title,
    RECEIVABLE_NOISE,
    new Set(debtor !== undefined ? [debtor.toLowerCase()] : []),
  )
  if (amount === undefined && title === undefined && debtor === undefined) return null

  const amountLabel = amount !== undefined ? `Por cobrar ${formatCOP(amount)}` : 'Por cobrar'
  const expectedDateISO = input.entities.dates[0]?.dateISO
  return {
    intent: 'create_receivable',
    label: `${amountLabel}${title !== undefined ? ` · ${title}` : ''}`,
    prefill: {
      ...(debtor !== undefined ? { debtor } : {}),
      ...(title !== undefined ? { title } : {}),
      ...(amount !== undefined ? { amount } : {}),
      ...(expectedDateISO !== undefined ? { expectedDateISO } : {}),
    },
  }
}

function buildTransferHandoff(
  input: ChatHandoffInput,
  amount: number | undefined,
): ChatHandoff | null {
  // A transfer without an amount has nothing to prefill beyond the source.
  if (amount === undefined) return null

  const from = transferSource(input.text)
  const direction = from === 'remunerated' ? 'Remunerado → Operativa' : 'Operativa → Remunerado'
  return {
    intent: 'transfer_pockets',
    label: `Transferencia ${formatCOP(amount)} · ${direction}`,
    prefill: { from, amount },
  }
}

/**
 * Turns a parsed debt/receivable/transfer intent into a form prefill. Pure:
 * it never touches money, storage or UI. The user confirms in the real form.
 */
export function buildChatHandoff(input: ChatHandoffInput): ChatHandoff | null {
  if (input.confidence < HANDOFF_MIN_CONFIDENCE) return null
  const amount = handoffAmount(input.entities.amounts)

  switch (input.intent) {
    case 'create_debt':
      return buildDebtHandoff(input, amount)
    case 'create_receivable':
      return buildReceivableHandoff(input, amount)
    case 'transfer_pockets':
      return buildTransferHandoff(input, amount)
    default:
      return null
  }
}
