import type { MovementFrequency, MovementKind } from '../types'
import { parseAmounts } from './amounts'
import { parseDates } from './dates'
import { buildDraftLabel, validateDraft } from './draft'
import { buildChatHandoff } from './handoff'
import { classifyIntent } from './intent'
import {
  findCategories,
  findFrequencies,
  findFuzzyCategories,
  findFuzzyKind,
  findKind,
  findPockets,
  findUnsupportedFrequencySpans,
  isStopword,
} from './lexicon'
import { normalizeText, tokenizeNormalized } from './normalize'
import { parseQuerySpec } from './query/parseQuery'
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

export interface ParseOptions {
  todayISO: string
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
])

const INCOME_TITLE_WORDS: ReadonlySet<string> = new Set([
  'salario',
  'sueldo',
  'prima',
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
const PAST_TENSE_REGISTRATION_RE = /\b(gaste|pague|compre|recibi|ingrese|cobre)\b/

function registrationModeFor(text: string): 'register' | 'register_and_pay' {
  return PAST_TENSE_REGISTRATION_RE.test(text) ? 'register_and_pay' : 'register'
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

function extractTitleTokens(text: string, consumed: readonly TextSpan[]): string[] {
  const kept = tokenizeNormalized(text)
    .filter((token) => !overlaps(token, consumed))
    .map((token) => token.text)
    .filter((token) => !NOISE_WORDS.has(token))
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
    // biweekly in FREQUENCY_MARKERS.
    return [
      { frequency: 'once', source: 'default' },
      { frequency: 'monthly', source: 'default' },
    ]
  }
  return [{ frequency: 'once', source: 'default' }]
}

export function parseChatMessage(input: string, options: ParseOptions): ParseResult {
  const normalized = normalizeText(input)
  const text = segmentGluedText(normalized.text)
  const todayISO = safeTodayISO(options.todayISO)

  const dates = parseDates(text, todayISO)
  const rawAmounts = parseAmounts(text)
  const exactKind = findKind(text)
  const frequencies = findFrequencies(text)
  const pockets = findPockets(text)
  const unsupportedSpans = findUnsupportedFrequencySpans(text)
  const unsupportedFrequency = unsupportedSpans.length > 0
  // A frequency marker can contain a category alias ("cada quincena" carries
  // "quincena" -> Ingresos). Drop the alias so the marker cannot flip the kind.
  const exactCategories = findCategories(text).filter(
    (category) => !overlaps(category, unsupportedSpans) && !overlaps(category, frequencies),
  )
  // A fuzzy category and a fuzzy verb can match the same typo ("salrio" is
  // closer to "salario" than to "salio"). Prefer the income category when it
  // overlaps, and otherwise keep the verb and drop the category.
  const preliminaryFuzzyCategories = findFuzzyCategories(text, exactCategories)
  let kind = exactKind
  if (!kind) {
    const fuzzyKind = findFuzzyKind(text)
    if (fuzzyKind) {
      const incomeCategory = preliminaryFuzzyCategories.find(
        (category) => category.category === 'Ingresos' && overlaps(category, [fuzzyKind]),
      )
      if (!incomeCategory) kind = fuzzyKind
    }
  }
  const fuzzyCategories = preliminaryFuzzyCategories.filter(
    (category) => !(kind !== undefined && overlaps(category, [kind])),
  )
  const categories = [...exactCategories, ...fuzzyCategories].sort(
    (left, right) => left.start - right.start,
  )

  const amountBlockers: TextSpan[] = [
    ...dates,
    ...frequencies,
    ...pockets,
    ...unsupportedSpans,
    ...(kind !== undefined ? [kind] : []),
  ]
  const amounts = rawAmounts.filter((amount) => !overlaps(amount, amountBlockers))

  const consumedForTitle: TextSpan[] = [
    ...amounts,
    ...dates,
    ...frequencies,
    ...pockets,
    ...unsupportedSpans,
    ...(kind !== undefined ? [kind] : []),
  ]
  const titleTokens = extractTitleTokens(text, consumedForTitle)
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

  const decision = classifyIntent(text, entities)
  if (decision.intent !== 'create_movement') {
    const query = decision.intent.startsWith('query_')
      ? (parseQuerySpec(text, entities, todayISO) ?? undefined)
      : undefined
    const handoff = buildChatHandoff({
      intent: decision.intent,
      text,
      entities,
      title,
      confidence: decision.confidence,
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
  const pocket = pockets[0]
  const pocketId = pocket?.pocketId ?? 'operating'
  const pocketSource: SlotSource = pocket !== undefined ? 'explicit' : 'default'
  const category = categories[0]?.category
  const registrationMode = registrationModeFor(text)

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

        candidates.push({
          id: `c${candidates.length + 1}`,
          intent: 'create_movement',
          draft,
          label: buildDraftLabel(draft, todayISO),
          score: clampScore(score),
          missing: validateDraft(draft),
          registrationMode,
          ...(title === undefined ? { warning: 'Ponle un nombre para encontrarlo después.' } : {}),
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
