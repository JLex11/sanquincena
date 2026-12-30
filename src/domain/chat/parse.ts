import {
  matchPersonalCategoryAliases,
  matchPersonalPocketAliases,
  type PersonalAlias,
} from '../cloudAssistant/personalAliases'
import { SEMIMONTHLY_DEFAULT_DAYS } from '../frequency'
import type { ProfileId } from '../profiles'
import type { MovementFrequency, MovementKind, Pocket } from '../types'
import { parseAmounts } from './amounts'
import { parseDates } from './dates'
import { buildDraftLabel, validateDraft } from './draft'
import { buildChatHandoff } from './handoff'
import { classifyIntent } from './intent'
import { findPockets, hasAnyPhrase, isStopword, scanCategoryEntities } from './lexicon'
import { hasWordAt, type NormalizedToken, normalizeText, tokenizeNormalized } from './normalize'
import { parseQuerySpec } from './query/parseQuery'
import { parseToolQuery } from './query/toolQuery'
import { segmentGluedText } from './segment'
import type {
  AmountEntity,
  ChatSlot,
  DateEntity,
  DraftCandidate,
  MovementDraft,
  ParsedEntities,
  ParseResult,
  SlotSource,
  TextSpan,
} from './types'
import { EXECUTION_SCORE_THRESHOLD } from './types'

export interface ParseOptions {
  todayISO: string
  /** Callers that already normalized and segmented (e.g. follow-ups) skip both passes. */
  alreadyNormalized?: boolean
  /**
   * Active pockets, so their names resolve to real ids ("desde Ahorro" →
   * pk-1). Optional: without it only the built-in aliases are recognized.
   */
  pockets?: readonly Pocket[]
  /** Learned personal category and pocket aliases injected after built-in lexicon passes. */
  personalAliases?: readonly PersonalAlias[]
  /** Active profile so business-only tool queries don't hijack personal prompts. */
  activeProfile?: ProfileId
}

/** Words that describe the act of recording, never part of the title. */
const NOISE_WORDS: ReadonlySet<string> = new Set([
  'registra',
  'registrar',
  'anota',
  'anotar',
  'agrega',
  'agregar',
  'crea',
  'crear',
  'nuevo',
  'nueva',
  'gasto',
  'gastos',
  'ingreso',
  'ingresos',
  'movimiento',
  'movimientos',
  'hola',
  'parce',
  'parcero',
  'oye',
  'ey',
  'uy',
  'ahi',
  'pero',
  'sino',
  'fui',
  'tal',
  'vez',
  'creo',
  'quizas',
  'capaz',
  'estoy',
  'seguro',
  'segura',
])

const INCOME_TITLE_WORDS: ReadonlySet<string> = new Set([
  'salario',
  'salarios',
  'sueldo',
  'sueldos',
  'prima',
  'bono',
  'bonificacion',
  'nomina',
  'freelance',
])

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const FALLBACK_TODAY_ISO = '1970-01-01'
const MAX_CANDIDATES = 3
const AMOUNT_SCORE_BONUS = 0.05
const CATEGORY_SCORE_BONUS = 0.03
const EXPLICIT_DATE_SCORE_BONUS = 0.02
const MISSING_TITLE_SCORE_PENALTY = 0.1

// Past-tense recording can register and pay in one action. Future or neutral
// phrasing only registers the plan, so the user confirms the cash movement.
const PAST_TENSE_REGISTRATION_RE =
  /\b(gaste|pague|compre|recibi|ingrese|cobre|vendi|gane|merque|tanquee|recargue|solte|mecatie|corone|me pagaron|me consignaron|me cobraron|me descontaron|me debitaron|me giraron|me pasaron|me transfirieron|me devolvieron|me reembolsaron|me cayo)\b/

function registrationModeFor(text: string): 'register' | 'register_and_pay' {
  return PAST_TENSE_REGISTRATION_RE.test(text) ? 'register_and_pay' : 'register'
}

const DOUBT_MARKERS = [
  'tal vez',
  'creo que',
  'no estoy seguro',
  'no estoy segura',
  'quizas',
  'capaz',
] as const

function doubtSpans(text: string): TextSpan[] {
  const spans: TextSpan[] = []
  for (const marker of DOUBT_MARKERS) {
    let from = 0
    while (from <= text.length - marker.length) {
      const start = text.indexOf(marker, from)
      if (start === -1) break
      if (hasWordAt(text, marker, start)) spans.push({ start, end: start + marker.length })
      from = start + 1
    }
  }
  return spans
}

const SINO_CORRECTION_RE = /\bno\s+(?:eran|fue|fueron|es|son|era)\b[\s\S]*?\bsino\b/
const AMOUNT_SUFFIX_MULTIPLIERS: Record<string, number> = {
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

function amountSuffixMultiplier(raw: string): number {
  const match = /(millones|millon|mil|palos|palo|luquitas|luquita|lucas|luca|mm|m|k)\s*$/.exec(
    raw.trim(),
  )
  if (match === null) return 1
  return AMOUNT_SUFFIX_MULTIPLIERS[match[1]!] ?? 1
}

function overlaps(span: TextSpan, spans: readonly TextSpan[]): boolean {
  return spans.some((other) => span.start < other.end && other.start < span.end)
}

function capitalizeFirst(value: string): string {
  if (value.length === 0) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}

/**
 * parseDates only needs a valid ISO day. Keep the parser total by falling back
 * to a fixed date when the caller passes something malformed.
 */
function safeTodayISO(value: string): string {
  const match = ISO_DATE_RE.exec(value)
  if (!match) return FALLBACK_TODAY_ISO
  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return FALLBACK_TODAY_ISO
  return value
}

function trimStopwordEdges(tokens: string[]): string[] {
  let start = 0
  let end = tokens.length
  while (start < end && isStopword(tokens[start]!)) start += 1
  while (end > start && isStopword(tokens[end - 1]!)) end -= 1
  return tokens.slice(start, end)
}

function markSpans(mask: Uint8Array, spans: readonly TextSpan[]): void {
  for (const span of spans) {
    const start = Math.max(0, span.start)
    const end = Math.min(span.end, mask.length)
    for (let index = start; index < end; index += 1) mask[index] = 1
  }
}

function overlapsMask(mask: Uint8Array, token: NormalizedToken): boolean {
  const end = Math.min(token.end, mask.length)
  for (let index = token.start; index < end; index += 1) {
    if (mask[index] === 1) return true
  }
  return false
}

function extractTitleTokens(
  text: string,
  consumed: readonly TextSpan[],
  tokens: readonly NormalizedToken[],
): string[] {
  const mask = new Uint8Array(text.length)
  markSpans(mask, consumed)
  const kept: string[] = []
  for (const token of tokens) {
    if (overlapsMask(mask, token)) continue
    if (NOISE_WORDS.has(token.text)) continue
    kept.push(token.text)
  }
  return trimStopwordEdges(kept)
}

function pickAmount(amounts: readonly AmountEntity[]): AmountEntity | undefined {
  if (amounts.length === 0) return undefined
  const unambiguous = amounts.filter((amount) => !amount.ambiguous)
  const pool = unambiguous.length > 0 ? unambiguous : amounts
  return pool.reduce((best, amount) => (amount.value > best.value ? amount : best))
}

function dayOfMonthFromISO(dateISO: string): number {
  return Number.parseInt(dateISO.slice(8, 10), 10)
}

function resolveDayOfMonth(dates: readonly DateEntity[], startDateISO: string): number {
  const dayDate = dates.find((date) => date.precision === 'day_of_month')
  return dayOfMonthFromISO(dayDate?.dateISO ?? startDateISO)
}

const EXPENSE_CATEGORIES: ReadonlySet<string> = new Set([
  'Comida',
  'Transporte',
  'Vivienda',
  'Servicios',
  'Salud',
  'Ocio',
  'Educacion',
  'Ropa',
  'Mascotas',
  'Familia',
  'Deudas',
  'Variables',
  'Ahorro',
])

interface KindVariant {
  kind: MovementKind
  source: SlotSource
  penalty: number
}

/**
 * When the sentence has no kind marker, the UI can show the most likely kind
 * first and the opposite as a second card. The alternative disappears as soon
 * as the user types an explicit verb ("gasté", "me llegó").
 */
function kindVariants(
  explicit: MovementKind | undefined,
  category: string | undefined,
  contentTokens: readonly string[],
  allowAlternative: boolean,
): KindVariant[] {
  if (explicit !== undefined) {
    return [{ kind: explicit, source: 'explicit', penalty: 0 }]
  }
  if (category === 'Ingresos' || contentTokens.some((token) => INCOME_TITLE_WORDS.has(token))) {
    return [{ kind: 'income', source: 'history', penalty: 0 }]
  }
  if (category !== undefined && EXPENSE_CATEGORIES.has(category)) {
    return [{ kind: 'expense', source: 'history', penalty: 0 }]
  }
  if (!allowAlternative) {
    return [{ kind: 'expense', source: 'default', penalty: 0 }]
  }
  return [
    { kind: 'expense', source: 'default', penalty: 0 },
    { kind: 'income', source: 'default', penalty: 0 },
  ]
}

function clampScore(score: number): number {
  return Math.min(1, Math.max(0, score))
}

interface AmountVariant {
  amount?: number
  ambiguous: boolean
}

interface FrequencyVariant {
  frequency: MovementFrequency
  source: SlotSource
}

function amountVariants(amounts: readonly AmountEntity[]): AmountVariant[] {
  const chosen = pickAmount(amounts)
  if (chosen === undefined) return [{ ambiguous: false }]
  if (chosen.ambiguous) {
    // A bare "50" may mean $50.000 or $50; the preferred scale goes first.
    return [
      { amount: chosen.value * 1_000, ambiguous: true },
      { amount: chosen.value, ambiguous: true },
    ]
  }

  // Several explicit amounts ("45 mil y 20 mil") are separate options, not a
  // sum. Keep the largest first and let the user pick the right one.
  const values = [...new Set(amounts.filter((item) => !item.ambiguous).map((item) => item.value))]
    .sort((left, right) => right - left)
    .slice(0, 3)

  return values.map((value) => ({ amount: value, ambiguous: false }))
}

function frequencyVariants(
  frequencies: readonly { frequency: MovementFrequency }[],
  unsupported: boolean,
): FrequencyVariant[] {
  const first = frequencies[0]
  if (first !== undefined) return [{ frequency: first.frequency, source: 'explicit' }]
  if (unsupported) {
    // Frequencies the app cannot represent yet fall back to once and monthly
    // instead of guessing. Quincenal is no longer one of them: it maps to
    // semimonthly and "cada 14 dias" to biweekly in FREQUENCY_MARKERS.
    return [
      { frequency: 'once', source: 'default' },
      { frequency: 'monthly', source: 'default' },
    ]
  }
  return [{ frequency: 'once', source: 'default' }]
}

export function parseChatMessage(input: string, options: ParseOptions): ParseResult {
  const text = options.alreadyNormalized ? input : segmentGluedText(normalizeText(input).text)
  const tokens = tokenizeNormalized(text)
  const todayISO = safeTodayISO(options.todayISO)

  const allDates = parseDates(text, todayISO)
  const rawAmounts = parseAmounts(text)
  const builtInPockets = findPockets(text, options.pockets)
  const pockets =
    builtInPockets.length > 0 || !options.personalAliases?.length
      ? builtInPockets
      : matchPersonalPocketAliases(text, options.personalAliases, options.pockets)
  // Frequency markers, kind markers and category aliases share one precedence
  // pass (see scanCategoryEntities); follow-ups use the exact same rules.
  const scan = scanCategoryEntities(text, tokens)
  const frequencies = scan.frequencies
  const unsupportedSpans = scan.unsupportedSpans
  const unsupportedFrequency = unsupportedSpans.length > 0
  const kind = scan.kind
  const categories =
    scan.categories.length > 0 || !options.personalAliases?.length
      ? scan.categories
      : matchPersonalCategoryAliases(text, options.personalAliases).filter(
          (item) => !overlaps(item, pockets),
        )
  // "todos los 15 y 30" is a frequency, not two dates or two amounts.
  const dates = allDates.filter((date) => !overlaps(date, frequencies))

  // Correction "no eran 50 mil ... sino 65": keep only the post-"sino" amount,
  // inheriting the scale of the first amount when the correction is bare.
  let correctedAmounts = rawAmounts
  let correctionSpans: TextSpan[] = []
  const sinoMatch = SINO_CORRECTION_RE.exec(text)
  if (sinoMatch !== null) {
    const sinoEnd = sinoMatch.index + sinoMatch[0].length
    const sinoStart = sinoMatch.index + sinoMatch[0].lastIndexOf('sino')
    const beforeSino = rawAmounts.filter((amount) => amount.end <= sinoStart)
    const afterSino = rawAmounts.filter((amount) => amount.start >= sinoEnd)
    const firstAmount = beforeSino[beforeSino.length - 1]
    const postAmount = afterSino[0]
    if (firstAmount !== undefined && postAmount !== undefined) {
      let adjusted = postAmount
      if (postAmount.ambiguous && !firstAmount.ambiguous) {
        const multiplier = amountSuffixMultiplier(firstAmount.raw)
        if (multiplier > 1) {
          adjusted = {
            ...postAmount,
            value: Math.round(postAmount.value * multiplier),
            ambiguous: false,
          }
        }
      } else if (postAmount.ambiguous && firstAmount.ambiguous) {
        // Both bare: amountVariants still offers the x1000 scale first.
        adjusted = postAmount
      }
      correctedAmounts = [adjusted]
      correctionSpans = [...beforeSino, { start: sinoMatch.index, end: postAmount.start }]
    }
  }

  const doubt = doubtSpans(text)
  const hasDoubt = doubt.length > 0 || hasAnyPhrase(text, DOUBT_MARKERS)

  const amountBlockers: TextSpan[] = [
    ...dates,
    ...frequencies,
    ...pockets,
    ...unsupportedSpans,
    ...(kind !== undefined ? [kind] : []),
  ]
  const amounts = correctedAmounts.filter((amount) => !overlaps(amount, amountBlockers))

  const consumedForTitle: TextSpan[] = [
    ...amounts,
    ...dates,
    ...frequencies,
    ...pockets,
    ...unsupportedSpans,
    ...correctionSpans,
    ...doubt,
    ...(kind !== undefined ? [kind] : []),
  ]
  const titleTokens = extractTitleTokens(text, consumedForTitle, tokens)
  const fallbackAlias = categories[0]?.alias
  const title =
    titleTokens.length > 0
      ? capitalizeFirst(titleTokens.join(' '))
      : fallbackAlias !== undefined
        ? capitalizeFirst(fallbackAlias)
        : undefined
  const contentTokens =
    titleTokens.length > 0
      ? titleTokens
      : fallbackAlias !== undefined
        ? tokenizeNormalized(fallbackAlias).map((token) => token.text)
        : []

  const entities: ParsedEntities = {
    amounts,
    dates,
    frequencies,
    pockets,
    categories,
    ...(kind !== undefined ? { kind } : {}),
    contentTokens,
  }

  const rawQuestion = input.trim().endsWith('?') || input.includes('¿') || text.trim().endsWith('?')
  const tool = parseToolQuery(text, input, { activeProfile: options.activeProfile })
  if (tool)
    return {
      normalized: text,
      entities,
      intent: 'query_movements',
      confidence: 0.95,
      candidates: [],
      missing: [],
      query: tool,
    }
  const decision = classifyIntent(text, entities, tokens, {
    isQuestion: rawQuestion,
    rawText: input,
  })
  if (decision.intent !== 'create_movement') {
    const parsedQuery = decision.intent.startsWith('query_')
      ? (parseQuerySpec(text, entities, todayISO, undefined, {
          alreadyNormalized: true,
          tokens,
          rawText: input,
          activeProfile: options.activeProfile,
        }) ?? undefined)
      : undefined
    // "cuánto moví este mes" explicitly asks for the net flow, unlike a bare
    // "movimientos" noun which should clarify gastos vs ingresos first.
    const query =
      parsedQuery?.kind === 'movements' &&
      parsedQuery.movementKind === undefined &&
      /\bmovi(?:do)?\b/.test(text)
        ? { ...parsedQuery, explicitNet: true }
        : parsedQuery
    const handoff = buildChatHandoff({
      intent: decision.intent,
      text,
      entities,
      title,
      confidence: decision.confidence,
      ...(options.pockets !== undefined ? { pockets: options.pockets } : {}),
    })
    return {
      normalized: text,
      entities,
      intent: decision.intent,
      confidence: decision.confidence,
      candidates: [],
      missing: [],
      ...(query !== undefined ? { query } : {}),
      ...(handoff !== null ? { handoff } : {}),
    }
  }

  const amount = pickAmount(amounts)
  const startDate = dates[0]
  const startDateISO = startDate?.dateISO ?? todayISO
  const startDateSource: SlotSource = startDate !== undefined ? 'explicit' : 'default'
  const source = /\bdesde\s+(?:(?:el|la|mi)\s+)?(?:bolsillo\s+)?/.exec(text)
  const sourceStart = source ? source.index + source[0].length : -1
  const namedSource =
    source && pockets.find((p) => p.start >= source.index && p.start <= sourceStart)
  const unresolvedSource =
    !!source &&
    !namedSource &&
    !dates.some((d) => d.start >= source.index && d.start <= sourceStart)
  const pocket = namedSource ?? pockets[0]
  const pocketId = pocket?.pocketId ?? 'operating'
  const pocketSource: SlotSource = pocket !== undefined ? 'explicit' : 'default'
  const category = categories[0]?.category
  const registrationMode = hasDoubt ? 'register' : registrationModeFor(text)

  const candidates: DraftCandidate[] = []
  const seen = new Set<string>()
  const kindChoices = kindVariants(
    kind?.kind,
    category,
    contentTokens,
    frequencies.length === 0 && !unsupportedFrequency && amount?.ambiguous !== true,
  )

  for (const amountVariant of amountVariants(amounts)) {
    for (const frequencyVariant of frequencyVariants(frequencies, unsupportedFrequency)) {
      for (const kindVariant of kindChoices) {
        const provenance: Partial<Record<ChatSlot, SlotSource>> = {
          kind: kindVariant.source,
          frequency: frequencyVariant.source,
          startDate: startDateSource,
          pocket: pocketSource,
          amount: amountVariant.amount !== undefined ? 'explicit' : 'default',
        }
        if (title !== undefined) provenance.title = 'explicit'
        if (category !== undefined) provenance.category = 'explicit'

        const draft: MovementDraft = {
          kind: kindVariant.kind,
          ...(title !== undefined ? { title } : {}),
          ...(amountVariant.amount !== undefined ? { amount: amountVariant.amount } : {}),
          frequency: frequencyVariant.frequency,
          startDateISO,
          ...(frequencyVariant.frequency !== 'once'
            ? { dayOfMonth: resolveDayOfMonth(dates, startDateISO) }
            : {}),
          // A quincenal phrase means twice a month: keep the default 15/30
          // payment days explicit in the draft so the rule carries them.
          ...(frequencyVariant.frequency === 'semimonthly'
            ? { semimonthlyDays: [...SEMIMONTHLY_DEFAULT_DAYS] }
            : {}),
          ...(category !== undefined ? { category } : {}),
          pocketId,
          provenance,
          ambiguousAmount: amountVariant.ambiguous,
        }

        const key = [
          draft.kind,
          draft.amount ?? '',
          draft.frequency,
          draft.startDateISO ?? '',
          draft.title ?? '',
          draft.category ?? '',
          draft.pocketId,
        ].join('|')
        if (seen.has(key)) continue
        seen.add(key)

        let score = decision.confidence - kindVariant.penalty
        if (draft.amount !== undefined) score += AMOUNT_SCORE_BONUS
        if (draft.category !== undefined) score += CATEGORY_SCORE_BONUS
        if (startDate !== undefined) score += EXPLICIT_DATE_SCORE_BONUS
        if (title === undefined) score -= MISSING_TITLE_SCORE_PENALTY
        // Doubt ("tal vez", "creo que", "no estoy seguro") must never execute
        // in one tap: cap below the execution threshold and only register.
        if (hasDoubt || unresolvedSource) score = Math.min(score, EXECUTION_SCORE_THRESHOLD - 0.05)

        candidates.push({
          id: `c${candidates.length + 1}`,
          intent: 'create_movement',
          draft,
          label: buildDraftLabel(draft, todayISO),
          score: clampScore(score),
          missing: unresolvedSource ? ['pocket', ...validateDraft(draft)] : validateDraft(draft),
          registrationMode,
          ...(unresolvedSource
            ? { warning: 'Revisa el nombre del bolsillo.' }
            : title === undefined
              ? { warning: 'Ponle un nombre para encontrarlo después.' }
              : {}),
        })

        if (candidates.length === MAX_CANDIDATES) break
      }
      if (candidates.length === MAX_CANDIDATES) break
    }
    if (candidates.length === MAX_CANDIDATES) break
  }

  return {
    normalized: text,
    entities,
    intent: decision.intent,
    confidence: decision.confidence,
    candidates,
    missing: candidates[0]?.missing ?? [],
  }
}
