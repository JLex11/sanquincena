/**
 * Unified v1 JSON contract for SanQuincena's on-device small language model
 * (Gemma 3 270M / FunctionGemma).
 *
 * Covers three fallback tasks under one compact schema:
 * - [CHAT]: colloquial Spanish financial utterances -> intent + slots
 * - [INBOX]: bank notifications/SMS -> tx extraction or noise rejection
 * - [RECEIPT]: noisy OCR text from receipts/screenshots -> tx extraction or rejection
 */

export type TaskMode = 'CHAT' | 'INBOX' | 'RECEIPT'

export const CANONICAL_CATEGORIES = [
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
  'Ingresos',
  'Variables',
  'Ahorro',
] as const

export type CanonicalCategory = (typeof CANONICAL_CATEGORIES)[number]

export const MOVEMENT_FREQUENCIES = [
  'once',
  'weekly',
  'biweekly',
  'semimonthly',
  'monthly',
  'semiannual',
  'annual',
  'monthly_buffer',
] as const

export type MovementFrequency = (typeof MOVEMENT_FREQUENCIES)[number]

export const CHAT_INTENTS = [
  'create_movement',
  'mark_paid',
  'create_debt',
  'create_receivable',
  'collect_receivable',
  'transfer_pockets',
  'query_movements',
  'query_balance',
  'query_projection',
  'query_upcoming',
  'query_debts',
  'query_receivables',
  'unknown',
] as const

export type ChatIntent = (typeof CHAT_INTENTS)[number]

export const QUERY_KINDS = [
  'movements',
  'breakdown',
  'trend',
  'events',
  'yields',
  'balance',
  'projection',
  'upcoming',
  'debts',
  'receivables',
] as const

export type QueryKind = (typeof QUERY_KINDS)[number]

export const QUERY_PERIODS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'weekend',
  'last_weekend',
  'this_month',
  'last_month',
  'this_year',
  'last_year',
  'next_7_days',
  'next_30_days',
  'all_time',
] as const

export type QueryPeriodId = (typeof QUERY_PERIODS)[number]

export const INBOX_TX_TYPES = [
  'purchase',
  'income',
  'withdrawal',
  'transfer_out',
  'transfer_in',
  'card_payment',
  'refund',
] as const

export type InboxTxType = (typeof INBOX_TX_TYPES)[number]

export const INBOX_REJECT_REASONS = [
  'otp',
  'marketing',
  'login',
  'reminder',
  'balance_only',
  'statement',
  'not_transaction',
  'invalid_amount',
] as const

export type InboxRejectReason = (typeof INBOX_REJECT_REASONS)[number]

export const RECEIPT_KINDS = [
  'purchase',
  'income',
  'refund',
  'transfer_out',
  'card_payment',
  'withdrawal',
] as const

export type ReceiptKind = (typeof RECEIPT_KINDS)[number]

export const RECEIPT_REJECT_REASONS = ['not_receipt', 'no_amount', 'empty'] as const

export type ReceiptRejectReason = (typeof RECEIPT_REJECT_REASONS)[number]

export const CURRENCIES = ['COP', 'USD', 'EUR', 'OTHER'] as const
export type Currency = (typeof CURRENCIES)[number]

// ── Output Shapes (flat, omit null/undefined keys to minimize output tokens) ──

export interface ChatOutput {
  intent: ChatIntent
  kind?: 'income' | 'expense'
  title?: string
  amount?: number
  category?: CanonicalCategory
  date?: string // YYYY-MM-DD
  frequency?: MovementFrequency
  paid?: boolean
  pocket?: string
  from?: string
  to?: string
  debtor?: string
  monthlyPayment?: number
  queryKind?: QueryKind
  movementKind?: 'income' | 'expense'
  period?: QueryPeriodId
  horizonDays?: number
  scope?: 'paid' | 'registered' | 'all'
  compare?: 'previous_period' | 'same_period_last_year'
}

export type InboxOutput =
  | {
      status: 'tx'
      type: InboxTxType
      direction: 'expense' | 'income'
      amount: number
      currency: Currency
      merchant?: string
      category?: CanonicalCategory
      date?: string // YYYY-MM-DD
      isInstallment?: boolean
      installmentsCount?: number
    }
  | {
      status: 'reject'
      reason: InboxRejectReason
    }

export type ReceiptOutput =
  | {
      status: 'tx'
      kind: ReceiptKind
      direction: 'expense' | 'income'
      amount: number
      currency: Currency
      merchant?: string
      category?: CanonicalCategory
      date?: string // YYYY-MM-DD
    }
  | {
      status: 'reject'
      reason: ReceiptRejectReason
    }

export type ModelOutput = ChatOutput | InboxOutput | ReceiptOutput

export interface TrainingSample {
  id: string
  task: TaskMode
  source: 'seed' | 'synthetic'
  user: string
  output: ModelOutput
}

export interface ChatMLSample {
  messages: Array<{
    role: 'system' | 'user' | 'assistant'
    content: string
  }>
  meta: {
    id: string
    task: TaskMode
    source: 'seed' | 'synthetic'
  }
}

/**
 * Compact system prompt kept intentionally short (~90 tokens) so prefill stays
 * fast on 270M mobile inference and prefix-caching works cleanly.
 */
export const SYSTEM_PROMPT = [
  'Eres el parser financiero de SanQuincena (Colombia, COP).',
  'Responde SOLO un objeto JSON valido, compacto y sin texto extra ni campos nulos.',
  'Categorias validas: Comida, Transporte, Vivienda, Servicios, Salud, Ocio, Educacion, Ropa, Mascotas, Familia, Deudas, Ingresos, Variables, Ahorro.',
  'Modos: [CHAT] extrae intent y slots; [INBOX] extrae transaccion bancaria o reject; [RECEIPT] extrae total/comercio de comprobante OCR o reject.',
].join(' ')

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const CATEGORY_SET = new Set<string>(CANONICAL_CATEGORIES)
const FREQ_SET = new Set<string>(MOVEMENT_FREQUENCIES)
const CHAT_INTENT_SET = new Set<string>(CHAT_INTENTS)
const QUERY_KIND_SET = new Set<string>(QUERY_KINDS)
const QUERY_PERIOD_SET = new Set<string>(QUERY_PERIODS)
const INBOX_TYPE_SET = new Set<string>(INBOX_TX_TYPES)
const INBOX_REJECT_SET = new Set<string>(INBOX_REJECT_REASONS)
const RECEIPT_KIND_SET = new Set<string>(RECEIPT_KINDS)
const RECEIPT_REJECT_SET = new Set<string>(RECEIPT_REJECT_REASONS)
const CURRENCY_SET = new Set<string>(CURRENCIES)

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isISODate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value)
}

export function validateModelOutput(task: TaskMode, raw: unknown): string[] {
  const errors: string[] = []
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return ['output must be a JSON object']
  }
  const obj = raw as Record<string, unknown>

  for (const [key, val] of Object.entries(obj)) {
    if (val === null || val === undefined) {
      errors.push(`key "${key}" must be omitted instead of null/undefined`)
    }
  }

  if (task === 'CHAT') {
    if (!CHAT_INTENT_SET.has(String(obj.intent))) {
      errors.push(`invalid CHAT intent: ${String(obj.intent)}`)
    }
    if (obj.kind !== undefined && obj.kind !== 'income' && obj.kind !== 'expense') {
      errors.push(`invalid kind: ${String(obj.kind)}`)
    }
    if (obj.amount !== undefined && !isPositiveNumber(obj.amount)) {
      errors.push(`invalid amount: ${String(obj.amount)}`)
    }
    if (obj.monthlyPayment !== undefined && !isPositiveNumber(obj.monthlyPayment)) {
      errors.push(`invalid monthlyPayment: ${String(obj.monthlyPayment)}`)
    }
    if (obj.category !== undefined && !CATEGORY_SET.has(String(obj.category))) {
      errors.push(`invalid category: ${String(obj.category)}`)
    }
    if (obj.date !== undefined && !isISODate(obj.date)) {
      errors.push(`invalid date: ${String(obj.date)}`)
    }
    if (obj.frequency !== undefined && !FREQ_SET.has(String(obj.frequency))) {
      errors.push(`invalid frequency: ${String(obj.frequency)}`)
    }
    if (obj.paid !== undefined && typeof obj.paid !== 'boolean') {
      errors.push(`invalid paid: ${String(obj.paid)}`)
    }
    if (obj.queryKind !== undefined && !QUERY_KIND_SET.has(String(obj.queryKind))) {
      errors.push(`invalid queryKind: ${String(obj.queryKind)}`)
    }
    if (
      obj.movementKind !== undefined &&
      obj.movementKind !== 'income' &&
      obj.movementKind !== 'expense'
    ) {
      errors.push(`invalid movementKind: ${String(obj.movementKind)}`)
    }
    if (obj.period !== undefined && !QUERY_PERIOD_SET.has(String(obj.period))) {
      errors.push(`invalid period: ${String(obj.period)}`)
    }
    if (
      obj.horizonDays !== undefined &&
      (obj.intent !== 'query_projection' ||
        obj.period !== undefined ||
        typeof obj.horizonDays !== 'number' ||
        !Number.isInteger(obj.horizonDays) ||
        obj.horizonDays < 1 ||
        obj.horizonDays > 365)
    ) {
      errors.push('invalid projection horizon')
    }
    if (
      obj.scope !== undefined &&
      obj.scope !== 'paid' &&
      obj.scope !== 'registered' &&
      obj.scope !== 'all'
    ) {
      errors.push(`invalid scope: ${String(obj.scope)}`)
    }
    if (
      obj.compare !== undefined &&
      obj.compare !== 'previous_period' &&
      obj.compare !== 'same_period_last_year'
    ) {
      errors.push(`invalid compare: ${String(obj.compare)}`)
    }
    return errors
  }

  if (task === 'INBOX') {
    if (obj.status === 'reject') {
      if (!INBOX_REJECT_SET.has(String(obj.reason))) {
        errors.push(`invalid INBOX reject reason: ${String(obj.reason)}`)
      }
      return errors
    }
    if (obj.status !== 'tx') {
      errors.push(`invalid INBOX status: ${String(obj.status)}`)
      return errors
    }
    if (!INBOX_TYPE_SET.has(String(obj.type))) {
      errors.push(`invalid INBOX type: ${String(obj.type)}`)
    }
    if (obj.direction !== 'expense' && obj.direction !== 'income') {
      errors.push(`invalid INBOX direction: ${String(obj.direction)}`)
    }
    if (!isPositiveNumber(obj.amount)) {
      errors.push(`invalid INBOX amount: ${String(obj.amount)}`)
    }
    if (!CURRENCY_SET.has(String(obj.currency))) {
      errors.push(`invalid INBOX currency: ${String(obj.currency)}`)
    }
    if (obj.merchant !== undefined && !isNonEmptyString(obj.merchant)) {
      errors.push('INBOX merchant must be non-empty string')
    }
    if (obj.category !== undefined && !CATEGORY_SET.has(String(obj.category))) {
      errors.push(`invalid INBOX category: ${String(obj.category)}`)
    }
    if (obj.date !== undefined && !isISODate(obj.date)) {
      errors.push(`invalid INBOX date: ${String(obj.date)}`)
    }
    return errors
  }

  if (task === 'RECEIPT') {
    if (obj.status === 'reject') {
      if (!RECEIPT_REJECT_SET.has(String(obj.reason))) {
        errors.push(`invalid RECEIPT reject reason: ${String(obj.reason)}`)
      }
      return errors
    }
    if (obj.status !== 'tx') {
      errors.push(`invalid RECEIPT status: ${String(obj.status)}`)
      return errors
    }
    if (!RECEIPT_KIND_SET.has(String(obj.kind))) {
      errors.push(`invalid RECEIPT kind: ${String(obj.kind)}`)
    }
    if (obj.direction !== 'expense' && obj.direction !== 'income') {
      errors.push(`invalid RECEIPT direction: ${String(obj.direction)}`)
    }
    if (!isPositiveNumber(obj.amount)) {
      errors.push(`invalid RECEIPT amount: ${String(obj.amount)}`)
    }
    if (!CURRENCY_SET.has(String(obj.currency))) {
      errors.push(`invalid RECEIPT currency: ${String(obj.currency)}`)
    }
    if (obj.merchant !== undefined && !isNonEmptyString(obj.merchant)) {
      errors.push('RECEIPT merchant must be non-empty string')
    }
    if (obj.category !== undefined && !CATEGORY_SET.has(String(obj.category))) {
      errors.push(`invalid RECEIPT category: ${String(obj.category)}`)
    }
    if (obj.date !== undefined && !isISODate(obj.date)) {
      errors.push(`invalid RECEIPT date: ${String(obj.date)}`)
    }
    return errors
  }

  errors.push(`unknown task: ${String(task)}`)
  return errors
}

export function toChatML(sample: TrainingSample): ChatMLSample {
  return {
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: sample.user },
      { role: 'assistant', content: JSON.stringify(sample.output) },
    ],
    meta: {
      id: sample.id,
      task: sample.task,
      source: sample.source,
    },
  }
}
