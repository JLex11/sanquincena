import { formatCOP } from '../format'
import { DEFAULT_REMUNERATED_POCKET_ID, OPERATING_POCKET_ID } from '../pockets'
import type { Pocket, PocketId } from '../types'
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
  /**
   * Active pockets, used to resolve a mentioned name to its real id and to
   * fall back to a yield pocket when the legacy "remunerada" no longer exists.
   */
  pockets?: readonly Pocket[]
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
  'cuota',
  'cuotas',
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
  'mil',
  'k',
  'm',
  'mm',
  'millon',
  'millones',
  'luca',
  'lucas',
  'luquita',
  'luquitas',
  'palo',
  'palos',
  'peso',
  'pesos',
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
 * unambiguous, or the first mention when every amount is ambiguous. A bare
 * small number is scaled x1000 first, exactly like parse.ts amount variants
 * ("le debo 80" starts at $80.000 in COP, not $80).
 */
function handoffAmount(amounts: readonly AmountEntity[]): number | undefined {
  if (amounts.length === 0) return undefined
  const unambiguous = amounts.filter((amount) => !amount.ambiguous)
  if (unambiguous.length === 0) return amounts[0]!.value * 1_000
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
function extractDebtor(
  text: string,
  dates: readonly DateEntity[],
  amounts: readonly AmountEntity[] = [],
): string | undefined {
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

  // "me debe 100 pedro": the debtor closes the sentence right after the amount.
  const trailing = /([a-z]+)$/.exec(text.trimEnd())
  if (trailing) {
    const token = trailing[1]!
    const tokenStart = text.trimEnd().length - token.length
    const afterAmount = amounts.some(
      (amount) => amount.end <= tokenStart && text.slice(amount.end, tokenStart).trim() === '',
    )
    const afterNumeric = /(?:\d|\b(?:mil|millones|millon|lucas|luca|palos|palo|k|m|mm)\b)\s*$/.test(
      text.slice(0, tokenStart),
    )
    if ((afterAmount || afterNumeric) && isDebtorToken(token, tokenStart, dates)) {
      return capitalizeFirst(token)
    }
  }

  return undefined
}

function activePocketList(pockets: readonly Pocket[] | undefined): readonly Pocket[] {
  if (pockets === undefined) return []
  return pockets.filter((pocket) => pocket.archived !== true)
}

/** Same policy as primaryYieldPocket(state), reading a bare pocket list. */
function primaryYieldPocketId(pockets: readonly Pocket[]): PocketId | undefined {
  const legacy = pockets.find(
    (pocket) => pocket.id === DEFAULT_REMUNERATED_POCKET_ID && pocket.rateEA > 0,
  )
  if (legacy !== undefined) return legacy.id
  return pockets.find((pocket) => pocket.rateEA > 0)?.id
}

function operatingIdOf(active: readonly Pocket[]): PocketId {
  if (active.length === 0) return OPERATING_POCKET_ID
  if (active.some((pocket) => pocket.id === OPERATING_POCKET_ID)) return OPERATING_POCKET_ID
  return active[0]!.id
}

/**
 * The legacy "remunerada" wording must keep working after the user renames or
 * deletes that pocket: resolve to the yield pocket when it exists, otherwise to
 * the operating pocket. Ids for user-named pockets already exist, so they pass
 * through untouched.
 */
function resolveTransferPocketId(
  id: PocketId,
  active: readonly Pocket[],
  hasPockets: boolean,
): PocketId {
  if (!hasPockets) return id
  if (active.some((pocket) => pocket.id === id)) return id
  if (id === DEFAULT_REMUNERATED_POCKET_ID) {
    return primaryYieldPocketId(active) ?? operatingIdOf(active)
  }
  return operatingIdOf(active)
}

/** "de la", "desde", "del" or a withdrawal verb mark the mention as the origin. */
const SOURCE_PREFIX_RE = /(?:^|[^a-z0-9])(?:desde|de|del)\s*(?:(?:la|el|los|las|mi|mis)\s*)?$/
const WITHDRAWAL_BEFORE_RE = /\b(?:saca|sacar|retira|retirar)\b/

function isSourceMention(text: string, start: number): boolean {
  const prefix = text.slice(0, start)
  return SOURCE_PREFIX_RE.test(prefix) || WITHDRAWAL_BEFORE_RE.test(prefix)
}

/**
 * Legacy wording for callers that hand over entities without parsed pockets
 * (and as a safety net when the alias was removed from the lexicon).
 */
const LEGACY_REMUNERATED_SOURCE_RE =
  /\b(?:desde|de|del)\s+(?:la\s+)?remunerad[ao]\b|\bsaca\b[\s\S]*\bremunerad[ao]\b/

// A destination pocket is only assumed when the phrase actually names one
// ("a la remunerada", "a ahorros") or uses a savings verb ("ahorra 200 mil").
// A generic "pase 200 mil" must not invent the remunerated pocket.
const LEGACY_DESTINATION_RE =
  /\b(?:a|para|hacia)\s+(?:(?:la|el|mi|mis)\s+)?(?:cuenta\s+)?(?:remunerad[ao]|ahorros?|alcancia)\b/
const SAVINGS_DESTINATION_RE = /\b(?:ahorra|ahorre|ahorrar)\b/

function transferPocketLabel(id: PocketId, active: readonly Pocket[]): string {
  const pocket = active.find((item) => item.id === id)
  if (pocket !== undefined) return pocket.name
  return id === DEFAULT_REMUNERATED_POCKET_ID ? 'Remunerado' : 'Operativa'
}

/**
 * "desde la remunerada", "de la remunerada" or "saca … remunerada" move money
 * out of that pocket. Everything else (including "a la remunerada") starts in
 * the operating pocket. User-named pockets work the same way through the
 * parsed pocket entities.
 */
function buildTransferHandoff(
  input: ChatHandoffInput,
  amount: number | undefined,
): ChatHandoff | null {
  // A transfer without an amount has nothing to prefill beyond the source.
  if (amount === undefined) return null

  const active = activePocketList(input.pockets)
  const hasPockets = input.pockets !== undefined
  const mentions = input.entities.pockets
  const sourceMention = mentions.find((mention) => isSourceMention(input.text, mention.start))
  const operatingId = operatingIdOf(active)

  const sourceId =
    sourceMention?.pocketId ??
    (LEGACY_REMUNERATED_SOURCE_RE.test(input.text) ? DEFAULT_REMUNERATED_POCKET_ID : undefined)
  const from =
    sourceId === undefined ? operatingId : resolveTransferPocketId(sourceId, active, hasPockets)

  let to: PocketId | undefined = operatingId
  if (from === operatingId) {
    const destination = mentions
      .filter((mention) => mention !== sourceMention)
      .map((mention) => resolveTransferPocketId(mention.pocketId, active, hasPockets))
      .find((id) => id !== operatingId)
    const hasDestination =
      destination !== undefined ||
      LEGACY_DESTINATION_RE.test(input.text) ||
      SAVINGS_DESTINATION_RE.test(input.text)
    to = hasDestination
      ? (destination ??
        primaryYieldPocketId(active) ??
        active.find((pocket) => pocket.id === DEFAULT_REMUNERATED_POCKET_ID)?.id ??
        active.find((pocket) => pocket.id !== operatingId)?.id ??
        DEFAULT_REMUNERATED_POCKET_ID)
      : undefined
  }

  const fromLabel = transferPocketLabel(from, active)
  const direction =
    to !== undefined ? `${fromLabel} → ${transferPocketLabel(to, active)}` : fromLabel
  return {
    intent: 'transfer_pockets',
    ...(sourceId === undefined ? { fromAssumed: true } : {}),
    label: `Transferencia ${formatCOP(amount)} · ${direction}`,
    prefill: { from, ...(to !== undefined ? { to } : {}), amount },
  }
}

const CUOTA_DEBT_RE = /\b(\d+)\s+cuotas?\s+de\b/
const CUOTA_SUFFIX_MULTIPLIERS: Record<string, number> = {
  k: 1_000,
  mil: 1_000,
  luca: 1_000,
  lucas: 1_000,
  luquita: 1_000,
  luquitas: 1_000,
  m: 1_000_000,
  millon: 1_000_000,
  millones: 1_000_000,
  palo: 1_000_000,
  palos: 1_000_000,
  mm: 1_000_000_000,
}

/** Unit installment value read from an amount entity raw ("100 k" -> 100000). Tolerates a trailing "cada una"/"c/u" so "100k cada una" still reads as the 100000 unit. */
function rawAmountValue(raw: string): number | undefined {
  const match =
    /^\$?\s*([\d.,]+)\s*(millones|millon|mil|palos|palo|luquitas|luquita|lucas|luca|mm|m|k)?(?:\s+(?:cada\s+un[oa]|c\/u))?\s*$/.exec(
      raw.trim(),
    )
  if (match === null) return undefined
  const body = match[1]!
  let base: number | undefined
  if (/^\d{1,3}(\.\d{3})+$/.test(body)) base = Number(body.replaceAll('.', ''))
  else if (/^\d+(\.\d+)?$/.test(body)) base = Number(body)
  else if (/^\d+,\d+$/.test(body)) base = Number(body.replace(',', '.'))
  if (base === undefined || !Number.isFinite(base)) return undefined
  const suffix = match[2]
  return Math.round(base * (suffix === undefined ? 1 : (CUOTA_SUFFIX_MULTIPLIERS[suffix] ?? 1)))
}

function buildDebtHandoff(input: ChatHandoffInput, amount: number | undefined): ChatHandoff | null {
  let name = cleanTitle(input.title, DEBT_NOISE)
  if (amount === undefined && name === undefined) return null

  // "3 cuotas de 100k de la tarjeta": the count is not part of the debt name,
  // and the installment amount becomes monthlyPayment with balance = n * cuota.
  const cuotaMatch = CUOTA_DEBT_RE.exec(input.text)
  let monthlyPayment: number | undefined
  let balance = amount
  if (cuotaMatch !== null && amount !== undefined) {
    const installments = Number.parseInt(cuotaMatch[1]!, 10)
    if (installments >= 1) {
      // Skip the installment count itself: in "3 cuotas de 100" the leading
      // "3" is an ambiguous amount entity that would otherwise win as the
      // unit (3000/9000 instead of 100000/300000).
      const postCuotaStart = (cuotaMatch.index ?? 0) + cuotaMatch[0].length
      const postAmount = input.entities.amounts.find((item) => item.start >= postCuotaStart)
      const unit = postAmount !== undefined ? rawAmountValue(postAmount.raw) : undefined
      if (postAmount?.ambiguous === true) {
        // Bare unit amounts scale x1000, exactly like parse.ts variants.
        monthlyPayment = postAmount.value * 1_000
        balance = monthlyPayment * installments
      } else if (
        unit !== undefined &&
        postAmount !== undefined &&
        Math.abs(unit * installments - postAmount.value) < 1
      ) {
        // parse.ts unit multiplication already stored the full balance.
        monthlyPayment = unit
        balance = postAmount.value
      } else if (unit !== undefined) {
        monthlyPayment = unit
        balance = unit * installments
      } else if (postAmount !== undefined) {
        monthlyPayment = amount ?? postAmount.value
        balance = monthlyPayment * installments
      } else {
        monthlyPayment = amount
        balance = amount !== undefined ? amount * installments : undefined
      }
      if (name !== undefined) {
        const cleaned = name
          .split(/\s+/)
          .filter((token) => !/^\d+$/.test(token))
          .join(' ')
          .trim()
        name = cleaned.length > 0 ? capitalizeFirst(cleaned) : undefined
      }
    }
  }

  const amountLabel = balance !== undefined ? `Deuda ${formatCOP(balance)}` : 'Deuda'
  return {
    intent: 'create_debt',
    label: `${amountLabel}${name !== undefined ? ` · ${name}` : ''}`,
    prefill: {
      ...(name !== undefined ? { name } : {}),
      ...(balance !== undefined ? { balance } : {}),
      ...(monthlyPayment !== undefined ? { monthlyPayment } : {}),
    },
  }
}

function buildReceivableHandoff(
  input: ChatHandoffInput,
  amount: number | undefined,
): ChatHandoff | null {
  const debtor = extractDebtor(input.text, input.entities.dates, input.entities.amounts)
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
