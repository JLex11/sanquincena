/**
 * Pure Template/Slot Memory for learning recurring user phrasings from
 * validated Gemini NLU responses without requiring manual user feedback.
 *
 * No React, storage, or native imports.
 */

import { parseAmounts } from '../chat/amounts'
import { findCategories } from '../chat/lexicon'
import { normalizeText } from '../chat/normalize'
import { parseQueryPeriod } from '../chat/query/period'
import type { ChatAnswer, QueryDirection, QueryPeriod } from '../chat/query/types'
import { CANONICAL_CATEGORIES, type CanonicalCategory } from '../localModel/contract'
import type { FinancialState } from '../types'
import { sanitizeCloudSearch } from './chatFallback'
import type { CloudActionPayload, CloudChatOutput, CloudQueryPayload } from './contract'

export const LEARNED_PATTERNS_SCHEMA_VERSION = 1 as const
export const MAX_LEARNED_PATTERNS = 200

export type LearnedSlotKind = 'PERIOD' | 'AMOUNT' | 'POCKET' | 'CATEGORY' | 'SEARCH' | 'TITLE'

export interface LearnedPattern {
  id: string
  template: string
  kind: 'query' | 'action'
  payload: CloudQueryPayload | CloudActionPayload
  slots: readonly LearnedSlotKind[]
  hits: number
  createdAt: number
  lastUsedAt: number
}

export interface LearnedMatchResult {
  pattern: LearnedPattern
  output: CloudChatOutput
}

export interface TemplatizeCloudSuccessParams {
  rawText: string
  output: CloudChatOutput
  state: FinancialState
  todayISO: string
  hadRecentTurns: boolean
  now?: number
}

interface TextSpanReplacement {
  start: number
  end: number
  slot: LearnedSlotKind
}

const VALID_SLOT_SET = new Set<string>([
  'PERIOD',
  'AMOUNT',
  'POCKET',
  'CATEGORY',
  'SEARCH',
  'TITLE',
])
const OPEN_SLOTS = new Set<LearnedSlotKind>(['SEARCH', 'TITLE'])

const FOLLOW_UP_PREFIX_RE = /^(?:y|pero|entonces|ahora|tampoco|tambien)\b/

const PERIOD_SPAN_SOURCES = [
  'el fin de semana pasado',
  'fin de semana pasado',
  'este fin de semana',
  'fin de semana',
  'mes antepasado',
  'el mes pasado',
  'mes pasado',
  'este mes',
  'la semana pasada',
  'semana pasada',
  'esta semana',
  'la quincena pasada',
  'quincena pasada',
  'quincena anterior',
  'esta quincena',
  'el ano pasado',
  'ano pasado',
  'este ano',
  'proximos?\\s+\\d+\\s+dias',
  'proximo mes',
  'proxima semana',
  'pasado manana',
  'anteayer',
  'antier',
  'ayer',
  'hoy',
  'manana',
  '(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\\s+(?:de\\s+|del\\s+)?\\d{4})?',
] as const

const PERIOD_SPAN_REGEXES = PERIOD_SPAN_SOURCES.map((source) => new RegExp(`\\b${source}\\b`, 'g'))
const FULL_PERIOD_GROUP_SOURCE = `(?:${PERIOD_SPAN_SOURCES.join('|')}|en\\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\\s+(?:de\\s+|del\\s+)?\\d{4})?)`
const FULL_PERIOD_PHRASE_RE = new RegExp(`^${FULL_PERIOD_GROUP_SOURCE}$`)

const ACTION_DATE_SPAN_REGEXES = [
  /\bpasado manana\b/g,
  /\banteayer\b/g,
  /\bantier\b/g,
  /\bayer\b/g,
  /\bhoy\b/g,
  /\bmanana\b/g,
]

const PAST_PERIOD_RE = /\b(?:pasad[oa]|anterior|antepasad[oa]|ayer|antier|anteayer)\b/
const FUTURE_PERIOD_RE = /\b(?:proxim[oa]s?|manana|siguiente)\b/

const OPERATING_POCKET_ALIASES = [
  'cuenta principal',
  'cuenta operativa',
  'cuenta debito',
  'principal',
  'operativa',
  'debito',
  'operating',
] as const

const REMUNERATED_POCKET_ALIASES = [
  'cuenta remunerada',
  'cuenta que renta',
  'bolsillo remunerado',
  'remunerada',
  'remunerado',
  'ahorros',
  'ahorro',
  'alcancia',
] as const

const CATEGORY_SYNONYMS: ReadonlyArray<readonly [string, CanonicalCategory]> = [
  ['entretenimiento', 'Ocio'],
  ['suscripciones', 'Servicios'],
  ['suscripcion', 'Servicios'],
  ['educacion', 'Educacion'],
  ['transporte', 'Transporte'],
  ['servicios', 'Servicios'],
  ['servicio', 'Servicios'],
  ['vivienda', 'Vivienda'],
  ['arriendo', 'Vivienda'],
  ['alquiler', 'Vivienda'],
  ['mascotas', 'Mascotas'],
  ['mascota', 'Mascotas'],
  ['mercado', 'Comida'],
  ['comida', 'Comida'],
  ['almuerzo', 'Comida'],
  ['desayuno', 'Comida'],
  ['cena', 'Comida'],
  ['hogar', 'Vivienda'],
  ['casa', 'Vivienda'],
  ['salud', 'Salud'],
  ['medico', 'Salud'],
  ['farmacia', 'Salud'],
  ['ocio', 'Ocio'],
  ['salida', 'Ocio'],
  ['salidas', 'Ocio'],
  ['ropa', 'Ropa'],
  ['familia', 'Familia'],
  ['deudas', 'Deudas'],
  ['deuda', 'Deudas'],
  ['ingresos', 'Ingresos'],
  ['ingreso', 'Ingresos'],
  ['salario', 'Ingresos'],
  ['nomina', 'Ingresos'],
  ['sueldo', 'Ingresos'],
  ['variables', 'Variables'],
  ['otros', 'Variables'],
  ['ahorros', 'Ahorro'],
  ['ahorro', 'Ahorro'],
  ['moto', 'Transporte'],
  ['vehiculo', 'Transporte'],
  ['gasolina', 'Transporte'],
  ['pasajes', 'Transporte'],
  ['pasaje', 'Transporte'],
  ['viajes', 'Ocio'],
  ['viaje', 'Ocio'],
  ['regalos', 'Variables'],
  ['regalo', 'Variables'],
]

const CANONICAL_CATEGORY_BY_FOLDED = new Map<string, CanonicalCategory>(
  CANONICAL_CATEGORIES.map((category) => [cleanTemplateText(category), category]),
)
for (const [alias, category] of CATEGORY_SYNONYMS) {
  if (!CANONICAL_CATEGORY_BY_FOLDED.has(alias)) {
    CANONICAL_CATEGORY_BY_FOLDED.set(alias, category)
  }
}

const SORTED_CATEGORY_ALIASES = Array.from(CANONICAL_CATEGORY_BY_FOLDED.keys()).sort(
  (a, b) => b.length - a.length,
)

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function cleanTemplateText(rawText: string): string {
  return normalizeText(rawText).text.trim()
}

export function isFollowUpFragment(rawText: string, hadRecentTurns: boolean): boolean {
  const cleaned = cleanTemplateText(rawText)
  if (cleaned === '') return true
  if (FOLLOW_UP_PREFIX_RE.test(cleaned)) return true
  if (hadRecentTurns && cleaned.split(/\s+/).length < 3) return true
  return false
}

/**
 * Guards against caching hallucinated or empty Gemini query outputs
 * (e.g. a verb placed into `search` that matched 0 movements).
 */
export function isLearnableQueryAnswer(
  answer: ChatAnswer | undefined,
  query?: CloudQueryPayload,
): boolean {
  if (!answer || answer.kind === 'clarify' || answer.kind === 'compound') return false
  if (answer.kind === 'events' && answer.events.length === 0) return false
  if (answer.kind === 'breakdown' && answer.rows.length === 0) return false
  if (answer.kind === 'debts' && answer.rows.length === 0) return false
  if (answer.kind === 'receivables' && answer.rows.length === 0) return false
  if (query?.search && answer.kind === 'metric' && answer.amount === 0) return false
  return true
}

function periodDirectionForPhrase(
  phrase: string,
  queryKind: CloudQueryPayload['queryKind'],
): QueryDirection {
  if (queryKind === 'projection' || queryKind === 'upcoming') return 'future'
  if (PAST_PERIOD_RE.test(phrase)) return 'past'
  if (FUTURE_PERIOD_RE.test(phrase)) return 'future'
  return 'current'
}

export function resolveSlotPeriod(
  phrase: string,
  todayISO: string,
  queryKind: CloudQueryPayload['queryKind'],
): QueryPeriod | null {
  const cleaned = cleanTemplateText(phrase)
  if (cleaned === '' || !FULL_PERIOD_PHRASE_RE.test(cleaned)) return null
  const direction = periodDirectionForPhrase(cleaned, queryKind)
  return parseQueryPeriod(cleaned, todayISO, direction)
}

function pocketCandidates(state: FinancialState): Array<{ alias: string; value: string }> {
  const active = state.pockets.filter((pocket) => pocket.archived !== true)
  const list: Array<{ alias: string; value: string }> = []
  for (const pocket of active) {
    const folded = cleanTemplateText(pocket.name)
    if (folded !== '') list.push({ alias: folded, value: pocket.name })
  }
  for (const alias of OPERATING_POCKET_ALIASES) {
    list.push({ alias, value: alias })
  }
  for (const alias of REMUNERATED_POCKET_ALIASES) {
    list.push({ alias, value: alias })
  }
  return list.sort((a, b) => b.alias.length - a.alias.length)
}

function canonicalPocketKey(value: string, state: FinancialState): string | null {
  const folded = cleanTemplateText(value)
  if (folded === '') return null
  const active = state.pockets.filter((pocket) => pocket.archived !== true)
  const exact = active.find(
    (pocket) => pocket.id === value.trim() || cleanTemplateText(pocket.name) === folded,
  )
  if (exact) {
    if (exact.id === 'operating') return 'group:operating'
    if (exact.id === 'remunerated') return 'group:remunerated'
    return `id:${exact.id}`
  }
  if (OPERATING_POCKET_ALIASES.includes(folded as (typeof OPERATING_POCKET_ALIASES)[number])) {
    return 'group:operating'
  }
  if (REMUNERATED_POCKET_ALIASES.includes(folded as (typeof REMUNERATED_POCKET_ALIASES)[number])) {
    return 'group:remunerated'
  }
  const bySub = active.find((pocket) => {
    const pName = cleanTemplateText(pocket.name)
    return pName.includes(folded) || folded.includes(pName)
  })
  if (bySub) {
    if (bySub.id === 'operating') return 'group:operating'
    if (bySub.id === 'remunerated') return 'group:remunerated'
    return `id:${bySub.id}`
  }
  return null
}

export function resolveSlotPocket(phrase: string, state: FinancialState): string | null {
  const cleaned = cleanTemplateText(phrase)
  if (cleaned === '') return null
  const active = state.pockets.filter((pocket) => pocket.archived !== true)
  const exact = active.find((pocket) => cleanTemplateText(pocket.name) === cleaned)
  if (exact) return exact.name
  if (OPERATING_POCKET_ALIASES.includes(cleaned as (typeof OPERATING_POCKET_ALIASES)[number])) {
    return cleaned
  }
  if (REMUNERATED_POCKET_ALIASES.includes(cleaned as (typeof REMUNERATED_POCKET_ALIASES)[number])) {
    return cleaned
  }
  return null
}

export function resolveSlotCategory(phrase: string): CanonicalCategory | null {
  const cleaned = cleanTemplateText(phrase)
  if (cleaned === '') return null
  return CANONICAL_CATEGORY_BY_FOLDED.get(cleaned) ?? null
}

function overlaps(span: { start: number; end: number }, existing: readonly TextSpanReplacement[]) {
  return existing.some((item) => span.start < item.end && span.end > item.start)
}

function findWholeWordSpan(
  text: string,
  phrase: string,
  existing: readonly TextSpanReplacement[],
): { start: number; end: number } | null {
  const needle = cleanTemplateText(phrase)
  if (needle === '') return null
  const regex = new RegExp(`(?<![a-z0-9])${escapeRegExp(needle)}(?![a-z0-9])`, 'g')
  for (const match of text.matchAll(regex)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    if (!overlaps({ start, end }, existing)) return { start, end }
  }
  return null
}

function findPeriodSpan(
  text: string,
  todayISO: string,
  queryKind: CloudQueryPayload['queryKind'],
  existing: readonly TextSpanReplacement[],
  regexes: readonly RegExp[] = PERIOD_SPAN_REGEXES,
): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null
  for (const sourceRegex of regexes) {
    const regex = new RegExp(sourceRegex.source, 'g')
    for (const match of text.matchAll(regex)) {
      const start = match.index ?? 0
      const end = start + match[0].length
      if (overlaps({ start, end }, existing)) continue
      const candidate = match[0]
      if (!resolveSlotPeriod(candidate, todayISO, queryKind)) continue
      if (best === null || end - start > best.end - best.start) {
        best = { start, end }
      }
    }
  }
  return best
}

function buildTemplateFromSpans(
  text: string,
  replacements: readonly TextSpanReplacement[],
): { template: string; slots: LearnedSlotKind[] } | null {
  const sorted = [...replacements].sort((a, b) => a.start - b.start)
  let out = ''
  let cursor = 0
  const slots: LearnedSlotKind[] = []
  for (const item of sorted) {
    if (item.start < cursor) return null
    out += text.slice(cursor, item.start)
    out += `{${item.slot}}`
    slots.push(item.slot)
    cursor = item.end
  }
  out += text.slice(cursor)
  const template = out.replace(/\s+/g, ' ').trim()
  if (template === '') return null

  const tokens = template.split(' ')
  let fixedCount = 0
  let openCount = 0
  let prevOpen = false
  for (const token of tokens) {
    const slotMatch = /^\{([A-Z]+)\}$/.exec(token)
    if (slotMatch && VALID_SLOT_SET.has(slotMatch[1]!)) {
      const slot = slotMatch[1] as LearnedSlotKind
      const isOpen = OPEN_SLOTS.has(slot)
      if (isOpen) {
        openCount += 1
        if (prevOpen || openCount > 1) return null
      }
      prevOpen = isOpen
    } else {
      fixedCount += 1
      prevOpen = false
    }
  }
  if (fixedCount < 2) return null

  return { template, slots }
}

/**
 * Generalizes a validated Gemini output + raw user text into a reusable
 * slot-based template, or returns `null` if caching it would be unsafe or
 * too generic.
 */
export function templatizeCloudSuccess(
  params: TemplatizeCloudSuccessParams,
): LearnedPattern | null {
  const { rawText, output, state, todayISO, hadRecentTurns } = params
  const now = params.now ?? Date.now()
  if (output.kind !== 'query' && output.kind !== 'action') return null
  if (output.kind === 'action' && output.action.intent !== 'create_movement') return null
  if (isFollowUpFragment(rawText, hadRecentTurns)) return null

  const normalized = cleanTemplateText(rawText)
  if (normalized === '') return null

  const replacements: TextSpanReplacement[] = []

  if (output.kind === 'query') {
    const payload: CloudQueryPayload = { ...output.query }
    if (
      payload.whatIfAmount !== undefined ||
      payload.horizonDays !== undefined ||
      payload.minAmount !== undefined ||
      payload.maxAmount !== undefined ||
      payload.limit !== undefined ||
      (payload.debtName !== undefined && payload.debtName.trim() !== '')
    ) {
      return null
    }

    if (payload.periodPreset || payload.startISO || payload.endISO) {
      const span = findPeriodSpan(normalized, todayISO, payload.queryKind, replacements)
      if (span) {
        replacements.push({ ...span, slot: 'PERIOD' })
        delete payload.periodPreset
        delete payload.startISO
        delete payload.endISO
        delete payload.periodLabel
      } else if (payload.startISO || payload.endISO) {
        return null
      }
    }

    if (payload.pocket) {
      const targetKey = canonicalPocketKey(payload.pocket, state)
      let matchedSpan: { start: number; end: number } | null = null
      const directSpan = findWholeWordSpan(normalized, payload.pocket, replacements)
      if (directSpan) {
        matchedSpan = directSpan
      } else if (targetKey) {
        for (const candidate of pocketCandidates(state)) {
          if (canonicalPocketKey(candidate.value, state) !== targetKey) continue
          const span = findWholeWordSpan(normalized, candidate.alias, replacements)
          if (span) {
            matchedSpan = span
            break
          }
        }
      }
      if (!matchedSpan) return null
      replacements.push({ ...matchedSpan, slot: 'POCKET' })
      delete payload.pocket
    }

    if (payload.category) {
      for (const alias of SORTED_CATEGORY_ALIASES) {
        if (resolveSlotCategory(alias) !== payload.category) continue
        const span = findWholeWordSpan(normalized, alias, replacements)
        if (span) {
          replacements.push({ ...span, slot: 'CATEGORY' })
          delete payload.category
          break
        }
      }
    }

    if (payload.search) {
      const sanitized = sanitizeCloudSearch(payload.search)
      if (!sanitized) return null
      const span =
        findWholeWordSpan(normalized, payload.search, replacements) ??
        findWholeWordSpan(normalized, sanitized, replacements)
      if (!span) return null
      replacements.push({ ...span, slot: 'SEARCH' })
      delete payload.search
    }

    const built = buildTemplateFromSpans(normalized, replacements)
    if (!built) return null

    return {
      id: `q:${built.template}`,
      template: built.template,
      kind: 'query',
      payload,
      slots: built.slots,
      hits: 1,
      createdAt: now,
      lastUsedAt: now,
    }
  }

  const payload: CloudActionPayload = { ...output.action }
  const amounts = parseAmounts(normalized)
  if (amounts.length !== 1 || amounts[0]!.ambiguous || amounts[0]!.value <= 0) return null
  const amountEntity = amounts[0]!
  const amountSpan =
    !overlaps(amountEntity, replacements) &&
    normalized.slice(amountEntity.start, amountEntity.end) === amountEntity.raw
      ? { start: amountEntity.start, end: amountEntity.end }
      : findWholeWordSpan(normalized, amountEntity.raw, replacements)
  if (!amountSpan) return null
  replacements.push({ ...amountSpan, slot: 'AMOUNT' })
  delete payload.amount

  if (payload.dateISO) {
    const span = findPeriodSpan(
      normalized,
      todayISO,
      'movements',
      replacements,
      ACTION_DATE_SPAN_REGEXES,
    )
    if (span) {
      replacements.push({ ...span, slot: 'PERIOD' })
      delete payload.dateISO
    } else if (payload.dateISO === todayISO) {
      delete payload.dateISO
    } else {
      return null
    }
  }

  if (payload.pocket) {
    const targetKey = canonicalPocketKey(payload.pocket, state)
    let matchedSpan = findWholeWordSpan(normalized, payload.pocket, replacements)
    if (!matchedSpan && targetKey) {
      for (const candidate of pocketCandidates(state)) {
        if (canonicalPocketKey(candidate.value, state) !== targetKey) continue
        const span = findWholeWordSpan(normalized, candidate.alias, replacements)
        if (span) {
          matchedSpan = span
          break
        }
      }
    }
    if (matchedSpan) {
      replacements.push({ ...matchedSpan, slot: 'POCKET' })
      delete payload.pocket
    }
  }

  if (payload.title) {
    const titleSpan = findWholeWordSpan(normalized, payload.title, replacements)
    if (titleSpan) {
      replacements.push({ ...titleSpan, slot: 'TITLE' })
      delete payload.title
      if (!replacements.some((item) => item.slot === 'CATEGORY')) {
        delete payload.category
      }
    }
  }

  const built = buildTemplateFromSpans(normalized, replacements)
  if (!built) return null

  return {
    id: `a:${built.template}`,
    template: built.template,
    kind: 'action',
    payload,
    slots: built.slots,
    hits: 1,
    createdAt: now,
    lastUsedAt: now,
  }
}

function fixedTokenCount(template: string): number {
  let count = 0
  for (const token of template.split(' ')) {
    const match = /^\{([A-Z]+)\}$/.exec(token)
    if (!match || !VALID_SLOT_SET.has(match[1]!)) count += 1
  }
  return count
}

function openSlotCount(slots: readonly LearnedSlotKind[]): number {
  let count = 0
  for (const slot of slots) {
    if (OPEN_SLOTS.has(slot)) count += 1
  }
  return count
}

function compileTemplateRegex(
  template: string,
): { regex: RegExp; slots: LearnedSlotKind[] } | null {
  const parts: string[] = []
  const slots: LearnedSlotKind[] = []
  for (const token of template.split(' ')) {
    const slotMatch = /^\{([A-Z]+)\}$/.exec(token)
    if (slotMatch && VALID_SLOT_SET.has(slotMatch[1]!)) {
      const slot = slotMatch[1] as LearnedSlotKind
      slots.push(slot)
      if (slot === 'PERIOD') {
        parts.push(`(${FULL_PERIOD_GROUP_SOURCE})`)
      } else if (slot === 'SEARCH') {
        parts.push('([a-z0-9][a-z0-9 ]{0,30}?)')
      } else if (slot === 'TITLE') {
        parts.push('([a-z0-9][a-z0-9 ]{0,40}?)')
      } else if (slot === 'AMOUNT') {
        parts.push('([$0-9a-z., ]+?)')
      } else {
        parts.push('(.+?)')
      }
    } else {
      parts.push(escapeRegExp(token))
    }
  }
  if (parts.length === 0) return null
  return {
    regex: new RegExp(`^${parts.join('\\s+')}$`),
    slots,
  }
}

/**
 * Matches normalized user text against locally learned templates and
 * reconstructs a fresh `CloudChatOutput` with validated current slots.
 */
export function matchLearnedPattern(
  rawText: string,
  patterns: readonly LearnedPattern[],
  state: FinancialState,
  todayISO: string,
): LearnedMatchResult | null {
  const normalized = cleanTemplateText(rawText)
  if (normalized === '' || patterns.length === 0) return null

  const sorted = [...patterns].sort(
    (a, b) =>
      openSlotCount(a.slots) - openSlotCount(b.slots) ||
      fixedTokenCount(b.template) - fixedTokenCount(a.template) ||
      b.hits - a.hits ||
      b.lastUsedAt - a.lastUsedAt,
  )

  for (const pattern of sorted) {
    const compiled = compileTemplateRegex(pattern.template)
    if (!compiled) continue
    const match = compiled.regex.exec(normalized)
    if (!match) continue

    if (pattern.kind === 'query') {
      const query: CloudQueryPayload = { ...(pattern.payload as CloudQueryPayload) }
      let valid = true
      for (let i = 0; i < compiled.slots.length; i += 1) {
        const slot = compiled.slots[i]!
        const captured = (match[i + 1] ?? '').trim()
        if (captured === '') {
          valid = false
          break
        }
        if (slot === 'PERIOD') {
          const period = resolveSlotPeriod(captured, todayISO, query.queryKind)
          if (!period) {
            valid = false
            break
          }
          if (period.id !== 'custom') {
            query.periodPreset = period.id
            delete query.startISO
            delete query.endISO
            delete query.periodLabel
          } else {
            delete query.periodPreset
            query.startISO = period.startISO
            query.endISO = period.endISO
            query.periodLabel = period.label
          }
        } else if (slot === 'POCKET') {
          const pocket = resolveSlotPocket(captured, state)
          if (!pocket) {
            valid = false
            break
          }
          query.pocket = pocket
        } else if (slot === 'CATEGORY') {
          const category = resolveSlotCategory(captured)
          if (!category) {
            valid = false
            break
          }
          query.category = category
        } else if (slot === 'SEARCH') {
          const search = sanitizeCloudSearch(captured)
          if (!search) {
            valid = false
            break
          }
          query.search = search
        } else {
          valid = false
          break
        }
      }
      if (!valid) continue
      return { pattern, output: { kind: 'query', query } }
    }

    const action: CloudActionPayload = { ...(pattern.payload as CloudActionPayload) }
    let valid = true
    for (let i = 0; i < compiled.slots.length; i += 1) {
      const slot = compiled.slots[i]!
      const captured = (match[i + 1] ?? '').trim()
      if (captured === '') {
        valid = false
        break
      }
      if (slot === 'AMOUNT') {
        const amounts = parseAmounts(captured)
        if (amounts.length !== 1 || amounts[0]!.ambiguous || amounts[0]!.value <= 0) {
          valid = false
          break
        }
        action.amount = amounts[0]!.value
      } else if (slot === 'PERIOD') {
        const period = resolveSlotPeriod(captured, todayISO, 'movements')
        if (!period || period.startISO !== period.endISO) {
          valid = false
          break
        }
        action.dateISO = period.startISO
      } else if (slot === 'POCKET') {
        const pocket = resolveSlotPocket(captured, state)
        if (!pocket) {
          valid = false
          break
        }
        action.pocket = pocket
      } else if (slot === 'TITLE') {
        const title = captured.trim()
        if (title === '') {
          valid = false
          break
        }
        action.title = title
        if (action.category === undefined) {
          const inferred = findCategories(title)[0]?.category
          if (inferred) {
            const canonical = resolveSlotCategory(inferred)
            if (canonical) action.category = canonical
          }
        }
      } else if (slot === 'CATEGORY') {
        const category = resolveSlotCategory(captured)
        if (!category) {
          valid = false
          break
        }
        action.category = category
      } else {
        valid = false
        break
      }
    }
    if (!valid) continue
    return { pattern, output: { kind: 'action', action } }
  }

  return null
}

export function upsertLearnedPattern(
  patterns: readonly LearnedPattern[],
  next: LearnedPattern,
  max = MAX_LEARNED_PATTERNS,
): LearnedPattern[] {
  const existing = patterns.find((item) => item.id === next.id)
  const merged: LearnedPattern = existing
    ? {
        ...next,
        hits: existing.hits + 1,
        createdAt: existing.createdAt,
        lastUsedAt: Math.max(existing.lastUsedAt, next.lastUsedAt),
      }
    : next
  const rest = patterns.filter((item) => item.id !== next.id)
  return [merged, ...rest]
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.hits - a.hits)
    .slice(0, max)
}

export function touchLearnedPattern(
  patterns: readonly LearnedPattern[],
  id: string,
  now = Date.now(),
): LearnedPattern[] {
  let changed = false
  const next = patterns.map((item) => {
    if (item.id !== id) return item
    changed = true
    return { ...item, hits: item.hits + 1, lastUsedAt: now }
  })
  return changed ? next : [...patterns]
}

export function removeLearnedPattern(
  patterns: readonly LearnedPattern[],
  id: string,
): LearnedPattern[] {
  return patterns.filter((item) => item.id !== id)
}
