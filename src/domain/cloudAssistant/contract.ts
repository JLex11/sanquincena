/**
 * Pure contract for SanQuincena's BYOK cloud assistant (Gemini structured NLU).
 *
 * Unlike the compact on-device 270M schema, this contract exposes the full
 * query engine catalog, explicit ISO date ranges, merchant/title search,
 * follow-up clarity suggestions, and confirmed action drafts. No React,
 * storage, or native imports.
 */

import type { QueryPeriodId } from '../chat/query/types'
import {
  CANONICAL_CATEGORIES,
  type CanonicalCategory,
  MOVEMENT_FREQUENCIES,
  type MovementFrequency,
} from '../localModel/contract'

export const CLOUD_ASSISTANT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'] as const
export type CloudAssistantModel = (typeof CLOUD_ASSISTANT_MODELS)[number]
export const DEFAULT_CLOUD_ASSISTANT_MODEL: CloudAssistantModel = 'gemini-3.5-flash-lite'

export const CLOUD_QUERY_KINDS = [
  'movements',
  'breakdown',
  'trend',
  'events',
  'yields',
  'balance',
  'safe_to_spend',
  'projection',
  'upcoming',
  'debts',
  'receivables',
  'briefing',
  'what_if',
  'goals',
  'vehicle',
  'budgets',
  'net_worth',
  'affordability',
  'income_split',
  'rate_comparison',
  'inbox',
  'receipts',
] as const
export type CloudQueryKind = (typeof CLOUD_QUERY_KINDS)[number]

export const CLOUD_PERIOD_PRESETS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_year',
  'last_year',
  'this_semimonth',
  'last_semimonth',
  'weekend',
  'last_weekend',
  'month_before_last',
  'next_month',
  'next_week',
  'next_7_days',
  'next_30_days',
  'all_time',
] as const satisfies readonly Exclude<QueryPeriodId, 'custom'>[]
export type CloudPeriodPreset = (typeof CLOUD_PERIOD_PRESETS)[number]

export const CLOUD_ACTION_INTENTS = [
  'create_movement',
  'mark_paid',
  'create_debt',
  'create_receivable',
  'collect_receivable',
  'pay_debt',
  'transfer_pockets',
] as const
export type CloudActionIntent = (typeof CLOUD_ACTION_INTENTS)[number]

export const CLOUD_SCOPES = ['paid', 'registered', 'all'] as const
export const CLOUD_COMPARES = ['previous_period', 'same_period_last_year'] as const
export const CLOUD_MEASURES = ['average_daily', 'largest_expense', 'savings'] as const
export const CLOUD_WHAT_IF_MODES = ['expense', 'income', 'debt_payment'] as const
export const CLOUD_GROUPINGS = ['none', 'category', 'month', 'merchant'] as const
export const CLOUD_SORT_BY = ['date', 'amount'] as const
export const CLOUD_SOURCE_FILTERS = ['recurring', 'once', 'debt'] as const

export interface CloudQueryPayload {
  queryKind: CloudQueryKind
  periodPreset?: CloudPeriodPreset
  startISO?: string
  endISO?: string
  periodLabel?: string
  movementKind?: 'income' | 'expense'
  category?: CanonicalCategory
  excludeCategory?: CanonicalCategory
  search?: string
  pocket?: string
  scope?: 'paid' | 'registered' | 'all'
  compare?: 'previous_period' | 'same_period_last_year'
  horizonDays?: number
  grouping?: 'none' | 'category' | 'month' | 'merchant'
  minAmount?: number
  maxAmount?: number
  limit?: number
  sortBy?: 'date' | 'amount'
  sourceFilter?: 'recurring' | 'once' | 'debt'
  measure?: 'average_daily' | 'largest_expense' | 'savings'
  whatIfAmount?: number
  whatIfMode?: 'expense' | 'income' | 'debt_payment'
  debtName?: string
}

export interface CloudActionPayload {
  intent: CloudActionIntent
  movementKind?: 'income' | 'expense'
  title?: string
  amount?: number
  category?: CanonicalCategory
  dateISO?: string
  frequency?: MovementFrequency
  paid?: boolean
  pocket?: string
  from?: string
  to?: string
  debtor?: string
  monthlyPayment?: number
}

export interface CloudClarifySuggestion {
  label: string
  query?: CloudQueryPayload
}

export interface CloudClarifyPayload {
  title: string
  body: string
  suggestions?: CloudClarifySuggestion[]
}

export type CloudChatOutput =
  | { kind: 'query'; query: CloudQueryPayload }
  | { kind: 'action'; action: CloudActionPayload }
  | { kind: 'clarify'; title: string; body: string; suggestions?: CloudClarifySuggestion[] }
  | { kind: 'unknown' }

export type CloudParseResult = { ok: true; data: CloudChatOutput } | { ok: false; error: string }

const QUERY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    queryKind: { type: 'STRING', enum: [...CLOUD_QUERY_KINDS] },
    periodPreset: { type: 'STRING', enum: [...CLOUD_PERIOD_PRESETS] },
    startISO: { type: 'STRING' },
    endISO: { type: 'STRING' },
    periodLabel: { type: 'STRING' },
    movementKind: { type: 'STRING', enum: ['income', 'expense'] },
    category: { type: 'STRING', enum: [...CANONICAL_CATEGORIES] },
    excludeCategory: { type: 'STRING', enum: [...CANONICAL_CATEGORIES] },
    search: { type: 'STRING' },
    pocket: { type: 'STRING' },
    scope: { type: 'STRING', enum: [...CLOUD_SCOPES] },
    compare: { type: 'STRING', enum: [...CLOUD_COMPARES] },
    horizonDays: { type: 'INTEGER' },
    grouping: { type: 'STRING', enum: [...CLOUD_GROUPINGS] },
    minAmount: { type: 'NUMBER' },
    maxAmount: { type: 'NUMBER' },
    limit: { type: 'INTEGER' },
    sortBy: { type: 'STRING', enum: [...CLOUD_SORT_BY] },
    sourceFilter: { type: 'STRING', enum: [...CLOUD_SOURCE_FILTERS] },
    measure: { type: 'STRING', enum: [...CLOUD_MEASURES] },
    whatIfAmount: { type: 'NUMBER' },
    whatIfMode: { type: 'STRING', enum: [...CLOUD_WHAT_IF_MODES] },
    debtName: { type: 'STRING' },
  },
  required: ['queryKind'],
} as const

/**
 * Gemini-compatible OpenAPI 3.0 subset schema for `generationConfig.responseSchema`.
 * Uses a flat top-level object with `kind` discriminator to avoid flaky `oneOf` behavior.
 */
export const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: ['query', 'action', 'clarify', 'unknown'] },
    query: QUERY_SCHEMA,
    action: {
      type: 'OBJECT',
      properties: {
        intent: { type: 'STRING', enum: [...CLOUD_ACTION_INTENTS] },
        movementKind: { type: 'STRING', enum: ['income', 'expense'] },
        title: { type: 'STRING' },
        amount: { type: 'NUMBER' },
        category: { type: 'STRING', enum: [...CANONICAL_CATEGORIES] },
        dateISO: { type: 'STRING' },
        frequency: { type: 'STRING', enum: [...MOVEMENT_FREQUENCIES] },
        paid: { type: 'BOOLEAN' },
        pocket: { type: 'STRING' },
        from: { type: 'STRING' },
        to: { type: 'STRING' },
        debtor: { type: 'STRING' },
        monthlyPayment: { type: 'NUMBER' },
      },
      required: ['intent'],
    },
    clarify: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        body: { type: 'STRING' },
        suggestions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING' },
              query: QUERY_SCHEMA,
            },
            required: ['label'],
          },
        },
      },
      required: ['title', 'body'],
    },
  },
  required: ['kind'],
} as const

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const QUERY_KIND_SET = new Set<string>(CLOUD_QUERY_KINDS)
const PERIOD_PRESET_SET = new Set<string>(CLOUD_PERIOD_PRESETS)
const ACTION_INTENT_SET = new Set<string>(CLOUD_ACTION_INTENTS)
const CATEGORY_SET = new Set<string>(CANONICAL_CATEGORIES)
const FREQUENCY_SET = new Set<string>(MOVEMENT_FREQUENCIES)
const SCOPE_SET = new Set<string>(CLOUD_SCOPES)
const COMPARE_SET = new Set<string>(CLOUD_COMPARES)
const MEASURE_SET = new Set<string>(CLOUD_MEASURES)
const WHAT_IF_MODE_SET = new Set<string>(CLOUD_WHAT_IF_MODES)
const GROUPING_SET = new Set<string>(CLOUD_GROUPINGS)
const SORT_BY_SET = new Set<string>(CLOUD_SORT_BY)
const SOURCE_FILTER_SET = new Set<string>(CLOUD_SOURCE_FILTERS)

const QUERY_ALLOWED_KEYS = new Set([
  'queryKind',
  'periodPreset',
  'startISO',
  'endISO',
  'periodLabel',
  'movementKind',
  'category',
  'excludeCategory',
  'search',
  'pocket',
  'scope',
  'compare',
  'horizonDays',
  'grouping',
  'minAmount',
  'maxAmount',
  'limit',
  'sortBy',
  'sourceFilter',
  'measure',
  'whatIfAmount',
  'whatIfMode',
  'debtName',
])

const ACTION_ALLOWED_KEYS = new Set([
  'intent',
  'movementKind',
  'title',
  'amount',
  'category',
  'dateISO',
  'frequency',
  'paid',
  'pocket',
  'from',
  'to',
  'debtor',
  'monthlyPayment',
])

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
    return leap ? 29 : 28
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

function isISODate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ISO_DATE_RE.exec(value)
  if (!match) return false
  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  if (year < 1 || month < 1 || month > 12) return false
  return day >= 1 && day <= daysInMonth(year, month)
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stripNullishAndEmpty(obj: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) continue
    if (typeof value === 'string' && value.trim() === '') continue
    cleaned[key] = value
  }
  return cleaned
}

function stripMarkdownFence(text: string): string {
  const trimmed = text.trim()
  if (!trimmed.startsWith('```')) return trimmed
  const firstBreak = trimmed.indexOf('\n')
  if (firstBreak < 0) return trimmed.replace(/^```(?:json)?/i, '').trim()
  return trimmed
    .slice(firstBreak + 1)
    .replace(/\n?```\s*$/, '')
    .trim()
}

function parseJsonInput(rawJson: unknown): { value: unknown } | { error: string } {
  if (typeof rawJson !== 'string') {
    if (rawJson !== null && typeof rawJson === 'object') return { value: rawJson }
    return { error: 'La respuesta del modelo no es JSON válido.' }
  }
  if (rawJson.trim().length === 0) return { error: 'La respuesta del modelo está vacía.' }
  const text = stripMarkdownFence(rawJson)
  try {
    return { value: JSON.parse(text) as unknown }
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return { value: JSON.parse(text.slice(start, end + 1)) as unknown }
      } catch {
        return { error: 'La respuesta del modelo no es JSON válido.' }
      }
    }
    return { error: 'La respuesta del modelo no es JSON válido.' }
  }
}

function validateQueryPayload(
  raw: unknown,
  prefix: string,
):
  | {
      ok: true
      data: CloudQueryPayload
    }
  | { ok: false; error: string } {
  if (!isPlainObject(raw)) return { ok: false, error: `${prefix} must be an object` }
  const obj = stripNullishAndEmpty(raw)
  const errors: string[] = []
  for (const key of Object.keys(obj)) {
    if (!QUERY_ALLOWED_KEYS.has(key)) errors.push(`unknown ${prefix} key: "${key}"`)
  }
  if (typeof obj.queryKind !== 'string' || !QUERY_KIND_SET.has(obj.queryKind)) {
    errors.push(`invalid ${prefix}.queryKind`)
  }
  if (
    obj.periodPreset !== undefined &&
    (typeof obj.periodPreset !== 'string' || !PERIOD_PRESET_SET.has(obj.periodPreset))
  ) {
    errors.push(`invalid ${prefix}.periodPreset`)
  }
  if (obj.startISO !== undefined && !isISODate(obj.startISO)) {
    errors.push(`invalid ${prefix}.startISO`)
  }
  if (obj.endISO !== undefined && !isISODate(obj.endISO)) {
    errors.push(`invalid ${prefix}.endISO`)
  }
  if (isISODate(obj.startISO) && isISODate(obj.endISO) && obj.startISO > obj.endISO) {
    errors.push(`${prefix}.startISO must be <= endISO`)
  }
  for (const field of ['periodLabel', 'search', 'pocket', 'debtName'] as const) {
    if (obj[field] !== undefined && !isNonEmptyString(obj[field])) {
      errors.push(`invalid ${prefix}.${field}`)
    }
  }
  if (
    obj.movementKind !== undefined &&
    obj.movementKind !== 'income' &&
    obj.movementKind !== 'expense'
  ) {
    errors.push(`invalid ${prefix}.movementKind`)
  }
  if (
    obj.category !== undefined &&
    (typeof obj.category !== 'string' || !CATEGORY_SET.has(obj.category))
  ) {
    errors.push(`invalid ${prefix}.category`)
  }
  if (
    obj.excludeCategory !== undefined &&
    (typeof obj.excludeCategory !== 'string' || !CATEGORY_SET.has(obj.excludeCategory))
  ) {
    errors.push(`invalid ${prefix}.excludeCategory`)
  }
  if (obj.scope !== undefined && (typeof obj.scope !== 'string' || !SCOPE_SET.has(obj.scope))) {
    errors.push(`invalid ${prefix}.scope`)
  }
  if (
    obj.compare !== undefined &&
    (typeof obj.compare !== 'string' || !COMPARE_SET.has(obj.compare))
  ) {
    errors.push(`invalid ${prefix}.compare`)
  }
  if (
    obj.horizonDays !== undefined &&
    (typeof obj.horizonDays !== 'number' ||
      !Number.isInteger(obj.horizonDays) ||
      obj.horizonDays < 1 ||
      obj.horizonDays > 365)
  ) {
    errors.push(`invalid ${prefix}.horizonDays`)
  }
  if (
    obj.grouping !== undefined &&
    (typeof obj.grouping !== 'string' || !GROUPING_SET.has(obj.grouping))
  ) {
    errors.push(`invalid ${prefix}.grouping`)
  }
  if (obj.minAmount !== undefined && !isPositiveFiniteNumber(obj.minAmount)) {
    errors.push(`invalid ${prefix}.minAmount`)
  }
  if (obj.maxAmount !== undefined && !isPositiveFiniteNumber(obj.maxAmount)) {
    errors.push(`invalid ${prefix}.maxAmount`)
  }
  if (
    obj.limit !== undefined &&
    (typeof obj.limit !== 'number' ||
      !Number.isInteger(obj.limit) ||
      obj.limit < 1 ||
      obj.limit > 50)
  ) {
    errors.push(`invalid ${prefix}.limit`)
  }
  if (
    obj.sortBy !== undefined &&
    (typeof obj.sortBy !== 'string' || !SORT_BY_SET.has(obj.sortBy))
  ) {
    errors.push(`invalid ${prefix}.sortBy`)
  }
  if (
    obj.sourceFilter !== undefined &&
    (typeof obj.sourceFilter !== 'string' || !SOURCE_FILTER_SET.has(obj.sourceFilter))
  ) {
    errors.push(`invalid ${prefix}.sourceFilter`)
  }
  if (
    obj.measure !== undefined &&
    (typeof obj.measure !== 'string' || !MEASURE_SET.has(obj.measure))
  ) {
    errors.push(`invalid ${prefix}.measure`)
  }
  if (obj.whatIfAmount !== undefined && !isPositiveFiniteNumber(obj.whatIfAmount)) {
    errors.push(`invalid ${prefix}.whatIfAmount`)
  }
  if (
    obj.whatIfMode !== undefined &&
    (typeof obj.whatIfMode !== 'string' || !WHAT_IF_MODE_SET.has(obj.whatIfMode))
  ) {
    errors.push(`invalid ${prefix}.whatIfMode`)
  }
  if (errors.length > 0) return { ok: false, error: errors.join('; ') }
  return { ok: true, data: obj as unknown as CloudQueryPayload }
}

function validateActionPayload(raw: unknown):
  | {
      ok: true
      data: CloudActionPayload
    }
  | { ok: false; error: string } {
  if (!isPlainObject(raw)) return { ok: false, error: 'action must be an object' }
  const obj = stripNullishAndEmpty(raw)
  const errors: string[] = []
  for (const key of Object.keys(obj)) {
    if (!ACTION_ALLOWED_KEYS.has(key)) errors.push(`unknown action key: "${key}"`)
  }
  if (typeof obj.intent !== 'string' || !ACTION_INTENT_SET.has(obj.intent)) {
    errors.push('invalid action.intent')
  }
  if (
    obj.movementKind !== undefined &&
    obj.movementKind !== 'income' &&
    obj.movementKind !== 'expense'
  ) {
    errors.push('invalid action.movementKind')
  }
  for (const field of ['title', 'pocket', 'from', 'to', 'debtor'] as const) {
    if (obj[field] !== undefined && !isNonEmptyString(obj[field])) {
      errors.push(`invalid action.${field}`)
    }
  }
  if (obj.amount !== undefined && !isPositiveFiniteNumber(obj.amount)) {
    errors.push('invalid action.amount')
  }
  if (obj.monthlyPayment !== undefined && !isPositiveFiniteNumber(obj.monthlyPayment)) {
    errors.push('invalid action.monthlyPayment')
  }
  if (
    obj.category !== undefined &&
    (typeof obj.category !== 'string' || !CATEGORY_SET.has(obj.category))
  ) {
    errors.push('invalid action.category')
  }
  if (obj.dateISO !== undefined && !isISODate(obj.dateISO)) {
    errors.push('invalid action.dateISO')
  }
  if (
    obj.frequency !== undefined &&
    (typeof obj.frequency !== 'string' || !FREQUENCY_SET.has(obj.frequency))
  ) {
    errors.push('invalid action.frequency')
  }
  if (obj.paid !== undefined && typeof obj.paid !== 'boolean') {
    errors.push('invalid action.paid')
  }
  if (errors.length > 0) return { ok: false, error: errors.join('; ') }
  return { ok: true, data: obj as unknown as CloudActionPayload }
}

function validateClarifyPayload(raw: unknown):
  | {
      ok: true
      data: { kind: 'clarify'; title: string; body: string; suggestions?: CloudClarifySuggestion[] }
    }
  | { ok: false; error: string } {
  if (!isPlainObject(raw)) return { ok: false, error: 'clarify must be an object' }
  const obj = stripNullishAndEmpty(raw)
  if (!isNonEmptyString(obj.title)) return { ok: false, error: 'invalid clarify.title' }
  if (!isNonEmptyString(obj.body)) return { ok: false, error: 'invalid clarify.body' }
  const suggestions: CloudClarifySuggestion[] = []
  if (obj.suggestions !== undefined) {
    if (!Array.isArray(obj.suggestions)) {
      return { ok: false, error: 'invalid clarify.suggestions' }
    }
    for (const [index, entry] of obj.suggestions.slice(0, 3).entries()) {
      if (!isPlainObject(entry)) {
        return { ok: false, error: `invalid clarify.suggestions[${index}]` }
      }
      const cleaned = stripNullishAndEmpty(entry)
      if (!isNonEmptyString(cleaned.label)) {
        return { ok: false, error: `invalid clarify.suggestions[${index}].label` }
      }
      if (cleaned.query !== undefined) {
        const parsedQuery = validateQueryPayload(
          cleaned.query,
          `clarify.suggestions[${index}].query`,
        )
        if (!parsedQuery.ok) return parsedQuery
        suggestions.push({ label: cleaned.label.trim(), query: parsedQuery.data })
      } else {
        suggestions.push({ label: cleaned.label.trim() })
      }
    }
  }
  return {
    ok: true,
    data: {
      kind: 'clarify',
      title: obj.title.trim(),
      body: obj.body.trim(),
      ...(suggestions.length > 0 ? { suggestions } : {}),
    },
  }
}

export function parseAndValidateCloudOutput(rawJson: unknown): CloudParseResult {
  const parsed = parseJsonInput(rawJson)
  if ('error' in parsed) return { ok: false, error: parsed.error }
  if (!isPlainObject(parsed.value)) return { ok: false, error: 'output must be a JSON object' }
  const obj = stripNullishAndEmpty(parsed.value)
  switch (obj.kind) {
    case 'unknown':
      return { ok: true, data: { kind: 'unknown' } }
    case 'query': {
      const result = validateQueryPayload(obj.query, 'query')
      if (!result.ok) return result
      return { ok: true, data: { kind: 'query', query: result.data } }
    }
    case 'action': {
      const result = validateActionPayload(obj.action)
      if (!result.ok) return result
      return { ok: true, data: { kind: 'action', action: result.data } }
    }
    case 'clarify':
      return validateClarifyPayload(obj.clarify)
    default:
      return { ok: false, error: `invalid kind: ${String(obj.kind)}` }
  }
}
