/**
 * Pure contract for SanQuincena's on-device local model (Gemma 3 270M v2).
 *
 * This mirrors `ml/assistant-model/schema.ts` field-for-field so the prompt
 * and JSON shapes used at training time are exactly what the app sends and
 * accepts at inference time. No React, storage or native imports.
 */

export type LocalModelTask = 'CHAT' | 'INBOX' | 'RECEIPT'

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

export const LOCAL_MODEL_CURRENCIES = ['COP', 'USD', 'EUR', 'OTHER'] as const
export type LocalModelCurrency = (typeof LOCAL_MODEL_CURRENCIES)[number]
export type Currency = LocalModelCurrency

export interface ChatOutput {
  intent: ChatIntent
  kind?: 'income' | 'expense'
  title?: string
  amount?: number
  category?: CanonicalCategory
  date?: string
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
      currency: LocalModelCurrency
      merchant?: string
      category?: CanonicalCategory
      date?: string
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
      currency: LocalModelCurrency
      merchant?: string
      category?: CanonicalCategory
      date?: string
    }
  | {
      status: 'reject'
      reason: ReceiptRejectReason
    }

export type LocalChatOutput = ChatOutput
export type LocalInboxOutput = InboxOutput
export type LocalReceiptOutput = ReceiptOutput
export type LocalModelOutput = ChatOutput | InboxOutput | ReceiptOutput
export type ModelOutput = LocalModelOutput

export interface LocalOutputByTask {
  CHAT: ChatOutput
  INBOX: InboxOutput
  RECEIPT: ReceiptOutput
}

export type LocalParseResult<T extends LocalModelTask = LocalModelTask> =
  | { ok: true; data: LocalOutputByTask[T] }
  | { ok: false; error: string }

/**
 * Identical to the system prompt used to train the v2 model. Do not reword:
 * any change here moves the prompt away from the fine-tuned distribution.
 */
export const LOCAL_MODEL_SYSTEM_PROMPT = [
  'Eres el parser financiero de SanQuincena (Colombia, COP).',
  'Responde SOLO un objeto JSON valido, compacto y sin texto extra ni campos nulos.',
  'Categorias validas: Comida, Transporte, Vivienda, Servicios, Salud, Ocio, Educacion, Ropa, Mascotas, Familia, Deudas, Ingresos, Variables, Ahorro.',
  'Modos: [CHAT] extrae intent y slots; [INBOX] extrae transaccion bancaria o reject; [RECEIPT] extrae total/comercio de comprobante OCR o reject.',
].join(' ')

/** Moderate confidence assigned to model-derived fields in the fallbacks. */
export const LOCAL_MODEL_FALLBACK_CONFIDENCE = 0.65

export function buildChatPrompt(
  text: string,
  todayISO: string,
  pocketNames: readonly string[],
): string {
  const pockets = pocketNames.filter((name) => name.trim().length > 0)
  const header =
    pockets.length > 0
      ? `[CHAT] today=${todayISO} pockets=${pockets.join(',')}`
      : `[CHAT] today=${todayISO}`
  return `${header}\n${text}`
}

export function buildInboxPrompt(text: string, todayISO: string, issuerHint?: string): string {
  const issuer = issuerHint?.trim()
  const header =
    issuer !== undefined && issuer.length > 0
      ? `[INBOX] today=${todayISO} issuer=${issuer}`
      : `[INBOX] today=${todayISO}`
  return `${header}\n${text}`
}

export function buildReceiptPrompt(text: string, todayISO: string): string {
  return `[RECEIPT] today=${todayISO}\n${text}`
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const CATEGORY_SET = new Set<string>(CANONICAL_CATEGORIES)
const FREQ_SET = new Set<string>(MOVEMENT_FREQUENCIES)
const CHAT_INTENT_SET = new Set<string>(CHAT_INTENTS)
const QUERY_KIND_SET = new Set<string>(QUERY_KINDS)
const QUERY_PERIOD_SET = new Set<string>(QUERY_PERIODS)
const INBOX_TYPE_SET = new Set<string>(INBOX_TX_TYPES)
const INBOX_REJECT_SET = new Set<string>(INBOX_REJECT_REASONS)
const RECEIPT_KIND_SET = new Set<string>(RECEIPT_KINDS)
const RECEIPT_REJECT_SET = new Set<string>(RECEIPT_REJECT_REASONS)
const CURRENCY_SET = new Set<string>(LOCAL_MODEL_CURRENCIES)
const TASK_SET = new Set<string>(['CHAT', 'INBOX', 'RECEIPT'])

const CHAT_KEYS = new Set([
  'intent',
  'kind',
  'title',
  'amount',
  'category',
  'date',
  'frequency',
  'paid',
  'pocket',
  'from',
  'to',
  'debtor',
  'monthlyPayment',
  'queryKind',
  'movementKind',
  'period',
  'horizonDays',
  'scope',
  'compare',
])
const INBOX_REJECT_KEYS = new Set(['status', 'reason'])
const INBOX_TX_KEYS = new Set([
  'status',
  'type',
  'direction',
  'amount',
  'currency',
  'merchant',
  'category',
  'date',
  'isInstallment',
  'installmentsCount',
])
const RECEIPT_REJECT_KEYS = new Set(['status', 'reason'])
const RECEIPT_TX_KEYS = new Set([
  'status',
  'kind',
  'direction',
  'amount',
  'currency',
  'merchant',
  'category',
  'date',
])

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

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
  if (match === null) return false
  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  if (year < 1 || month < 1 || month > 12) return false
  return day >= 1 && day <= daysInMonth(year, month)
}

function rejectUnknownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  task: LocalModelTask,
  errors: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) errors.push(`unknown ${task} key: "${key}"`)
  }
}

function validateChatOutput(obj: Record<string, unknown>): string[] {
  const errors: string[] = []
  rejectUnknownKeys(obj, CHAT_KEYS, 'CHAT', errors)
  if (!CHAT_INTENT_SET.has(String(obj.intent))) {
    errors.push(`invalid CHAT intent: ${String(obj.intent)}`)
  }
  if (obj.kind !== undefined && obj.kind !== 'income' && obj.kind !== 'expense') {
    errors.push(`invalid kind: ${String(obj.kind)}`)
  }
  for (const field of ['title', 'pocket', 'from', 'to', 'debtor'] as const) {
    if (obj[field] !== undefined && !isNonEmptyString(obj[field])) {
      errors.push(`invalid ${field}: must be a non-empty string when present`)
    }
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

function validateInboxOutput(obj: Record<string, unknown>): string[] {
  const errors: string[] = []
  if (obj.status === 'reject') {
    rejectUnknownKeys(obj, INBOX_REJECT_KEYS, 'INBOX', errors)
    if (!INBOX_REJECT_SET.has(String(obj.reason))) {
      errors.push(`invalid INBOX reject reason: ${String(obj.reason)}`)
    }
    return errors
  }
  if (obj.status !== 'tx') {
    errors.push(`invalid INBOX status: ${String(obj.status)}`)
    return errors
  }
  rejectUnknownKeys(obj, INBOX_TX_KEYS, 'INBOX', errors)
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
  if (obj.isInstallment !== undefined && typeof obj.isInstallment !== 'boolean') {
    errors.push(`invalid INBOX isInstallment: ${String(obj.isInstallment)}`)
  }
  if (
    obj.installmentsCount !== undefined &&
    (!Number.isInteger(obj.installmentsCount) || (obj.installmentsCount as number) <= 0)
  ) {
    errors.push(`invalid INBOX installmentsCount: ${String(obj.installmentsCount)}`)
  }
  return errors
}

function validateReceiptOutput(obj: Record<string, unknown>): string[] {
  const errors: string[] = []
  if (obj.status === 'reject') {
    rejectUnknownKeys(obj, RECEIPT_REJECT_KEYS, 'RECEIPT', errors)
    if (!RECEIPT_REJECT_SET.has(String(obj.reason))) {
      errors.push(`invalid RECEIPT reject reason: ${String(obj.reason)}`)
    }
    return errors
  }
  if (obj.status !== 'tx') {
    errors.push(`invalid RECEIPT status: ${String(obj.status)}`)
    return errors
  }
  rejectUnknownKeys(obj, RECEIPT_TX_KEYS, 'RECEIPT', errors)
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

function stripMarkdownFence(text: string): string {
  const trimmed = text.trim()
  if (!trimmed.startsWith('```')) return trimmed
  const firstBreak = trimmed.indexOf('\n')
  if (firstBreak < 0) return trimmed.replace(/^```(?:json)?/i, '').trim()
  const withoutOpening = trimmed.slice(firstBreak + 1)
  return withoutOpening.replace(/\n?```\s*$/, '').trim()
}

function parseJsonCandidate(rawJson: unknown): { value: unknown } | { error: string } {
  if (typeof rawJson !== 'string') {
    if (typeof rawJson === 'object' && rawJson !== null) return { value: rawJson }
    return { error: 'model output must be a JSON string or object' }
  }
  if (rawJson.trim().length === 0) return { error: 'empty model output' }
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
        return { error: 'model output is not valid JSON' }
      }
    }
    return { error: 'model output is not valid JSON' }
  }
}

export function parseAndValidateLocalOutput<T extends LocalModelTask>(
  task: T,
  rawJson: string,
): LocalParseResult<T>
export function parseAndValidateLocalOutput(
  task: LocalModelTask,
  rawJson: string,
): LocalParseResult<LocalModelTask> {
  const normalizedTask = String(task).trim().toUpperCase()
  if (!TASK_SET.has(normalizedTask)) {
    return { ok: false, error: `unknown task: ${String(task)}` }
  }
  const activeTask = normalizedTask as LocalModelTask
  const parsed = parseJsonCandidate(rawJson)
  if ('error' in parsed) return { ok: false, error: parsed.error }

  const raw = parsed.value
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'output must be a JSON object' }
  }
  const obj = raw as Record<string, unknown>
  const errors: string[] = []
  for (const [key, val] of Object.entries(obj)) {
    if (val === null || val === undefined) {
      errors.push(`key "${key}" must be omitted instead of null/undefined`)
    }
  }
  if (activeTask === 'CHAT') errors.push(...validateChatOutput(obj))
  else if (activeTask === 'INBOX') errors.push(...validateInboxOutput(obj))
  else errors.push(...validateReceiptOutput(obj))

  if (errors.length > 0) return { ok: false, error: errors.join('; ') }
  return { ok: true, data: obj as LocalOutputByTask[LocalModelTask] }
}
