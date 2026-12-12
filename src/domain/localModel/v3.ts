import {
  type CanonicalCategory,
  type InboxRejectReason,
  type LocalModelOutput,
  type LocalModelTask,
  parseAndValidateLocalOutput,
  type ReceiptRejectReason,
} from './contract'

export type FormatV3 = 'compact' | 'positional' | 'v31'

// Disjoint codes keep a receipt rejection from being interpreted as an inbox rejection.
const reasons = {
  INBOX: {
    otp: 1,
    marketing: 2,
    login: 3,
    reminder: 4,
    balance_only: 5,
    statement: 6,
    not_transaction: 7,
    invalid_amount: 8,
  } satisfies Record<InboxRejectReason, number>,
  RECEIPT: { not_receipt: 9, no_amount: 10, empty: 11 } satisfies Record<
    ReceiptRejectReason,
    number
  >,
}

export function systemPromptV3(format: FormatV3) {
  if (format === 'v31') {
    return 'SanQuincena v3.1 Colombia COP. [CHAT] intención, [INBOX] transacción, [RECEIPT] comprobante. Solo arreglo JSON. Copia nombres completos, montos y fechas. Rechaza ofertas sin movimiento con [0,2]. Usa motivos numéricos.'
  }
  const shape = format === 'compact' ? 'objeto de claves cortas' : 'arreglo posicional'
  return `SanQuincena v3 Colombia COP. [CHAT] intención, [INBOX] transacción o rechazo, [RECEIPT] comprobante o rechazo. Responde solo JSON, ${shape}. Conserva montos y fechas. Nunca inventes movimientos.`
}

const categories: Record<CanonicalCategory, number> = {
  Transporte: 1,
  Comida: 2,
  Vivienda: 3,
  Servicios: 4,
  Salud: 5,
  Ocio: 6,
  Educacion: 7,
  Ropa: 8,
  Mascotas: 9,
  Familia: 10,
  Deudas: 11,
  Ingresos: 12,
  Variables: 13,
  Ahorro: 14,
}

const aliases = {
  amount: 'a',
  category: 'c',
  title: 't',
  date: 'd',
  paid: 'p',
  frequency: 'f',
  pocket: 'b',
  from: 's',
  to: 'e',
  debtor: 'n',
  monthlyPayment: 'm',
  period: 'r',
  queryKind: 'q',
  movementKind: 'k',
  scope: 'u',
  compare: 'v',
  horizonDays: 'h',
  merchant: 'l',
  direction: 'x',
  currency: 'y',
  installmentsCount: 'j',
  isInstallment: 'z',
  reason: 'w',
}

type Field = keyof typeof aliases
type Layout = { code: number; fixed: Record<string, string>; slots: Field[] }
const movement: Field[] = ['amount', 'category', 'title', 'date', 'paid', 'pocket', 'frequency']
const transaction: Field[] = ['amount', 'direction', 'currency', 'merchant', 'category', 'date']
const chat: Layout[] = [
  { code: 0, fixed: { intent: 'unknown' }, slots: [] },
  { code: 1, fixed: { intent: 'create_movement', kind: 'expense' }, slots: movement },
  { code: 2, fixed: { intent: 'create_movement', kind: 'income' }, slots: movement },
  { code: 3, fixed: { intent: 'mark_paid', kind: 'expense' }, slots: movement },
  { code: 4, fixed: { intent: 'mark_paid', kind: 'income' }, slots: movement },
  {
    code: 5,
    fixed: { intent: 'create_debt' },
    slots: ['amount', 'title', 'monthlyPayment', 'date'],
  },
  { code: 6, fixed: { intent: 'create_receivable' }, slots: ['amount', 'debtor', 'date', 'title'] },
  { code: 7, fixed: { intent: 'collect_receivable' }, slots: ['amount', 'debtor', 'date'] },
  { code: 8, fixed: { intent: 'transfer_pockets' }, slots: ['amount', 'from', 'to', 'date'] },
  {
    code: 9,
    fixed: { intent: 'query_movements' },
    slots: ['queryKind', 'period', 'movementKind', 'category', 'scope', 'compare', 'pocket'],
  },
  { code: 10, fixed: { intent: 'query_balance', queryKind: 'balance' }, slots: ['pocket'] },
  {
    code: 11,
    fixed: { intent: 'query_projection', queryKind: 'projection' },
    slots: ['period', 'horizonDays'],
  },
  { code: 12, fixed: { intent: 'query_upcoming', queryKind: 'upcoming' }, slots: ['period'] },
  { code: 13, fixed: { intent: 'query_debts', queryKind: 'debts' }, slots: [] },
  { code: 14, fixed: { intent: 'query_receivables', queryKind: 'receivables' }, slots: [] },
]

function financialLayouts(task: 'INBOX' | 'RECEIPT'): Layout[] {
  const types = {
    purchase: 1,
    income: 2,
    refund: 3,
    transfer_out: 4,
    card_payment: 5,
    withdrawal: 6,
    transfer_in: 7,
  }
  const layouts: Layout[] = [{ code: 0, fixed: { status: 'reject' }, slots: ['reason'] }]
  for (const [name, code] of Object.entries(types)) {
    if (task === 'RECEIPT' && name === 'transfer_in') continue
    layouts.push({
      code,
      fixed: { status: 'tx', [task === 'INBOX' ? 'type' : 'kind']: name },
      slots:
        task === 'INBOX' ? [...transaction, 'isInstallment', 'installmentsCount'] : transaction,
    })
  }
  return layouts
}

const layouts = {
  CHAT: chat,
  INBOX: financialLayouts('INBOX'),
  RECEIPT: financialLayouts('RECEIPT'),
}

// Codes and slot order belong to the model version. A missing interior slot
// needs a placeholder so a date or a false payment flag cannot slide left.
export function encodeV3(task: LocalModelTask, format: FormatV3, output: LocalModelOutput): string {
  const data: Record<string, unknown> = { ...output }
  const layout = layouts[task].find(({ fixed }) =>
    Object.entries(fixed).every(([key, value]) => data[key] === value),
  )
  if (!layout) throw new Error(`Unsupported ${task} output: ${JSON.stringify(output)}`)
  for (const key of Object.keys(layout.fixed)) delete data[key]
  const array: unknown[] = [layout.code]
  const object: Record<string, unknown> = { i: layout.code }
  for (const field of layout.slots) {
    const value = data[field]
    delete data[field]
    let wire = value
    if (field === 'category' && value !== undefined) wire = categories[value as CanonicalCategory]
    if (format === 'v31' && field === 'reason' && task !== 'CHAT') {
      wire = Object.entries(reasons[task]).find(([key]) => key === value)?.[1]
      if (wire === undefined) throw new Error(`Invalid ${task} rejection`)
    }
    array.push(wire ?? null)
    if (wire !== undefined) object[aliases[field]] = wire
  }
  if (Object.keys(data).length) throw new Error(`Unmapped fields: ${Object.keys(data).join(',')}`)
  while (array.at(-1) === null) array.pop()
  return JSON.stringify(format === 'compact' ? object : array)
}

export function decodeV3(
  task: LocalModelTask,
  format: FormatV3,
  raw: string,
): LocalModelOutput | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) !== (format !== 'compact')
  )
    return null
  const object = parsed as Record<string, unknown>
  const code = Array.isArray(parsed) ? parsed[0] : object.i
  const layout = layouts[task].find((entry) => entry.code === code)
  if (!layout) return null
  if (Array.isArray(parsed)) {
    if (parsed.length > layout.slots.length + 1 || parsed.at(-1) === null) return null
  } else {
    const allowed = new Set(['i', ...layout.slots.map((field) => aliases[field])])
    if (Object.keys(object).some((key) => !allowed.has(key))) return null
  }
  const data: Record<string, unknown> = { ...layout.fixed }
  for (const [index, field] of layout.slots.entries()) {
    const value = Array.isArray(parsed) ? parsed[index + 1] : object[aliases[field]]
    if (value === undefined || (Array.isArray(parsed) && value === null)) continue
    if (typeof value === 'object') return null
    if (format === 'v31' && field === 'reason' && task !== 'CHAT') {
      const entry = Object.entries(reasons[task]).find(([, id]) => id === value)
      if (!entry) return null
      data.reason = entry[0]
    } else if (field === 'category') {
      const category = Object.entries(categories).find(([, id]) => id === value)
      if (!category) return null
      data.category = category[0]
    } else data[field] = value
  }
  if (task === 'CHAT') {
    switch (data.intent) {
      case 'create_movement':
      case 'create_debt':
      case 'create_receivable':
      case 'transfer_pockets':
        if (data.amount === undefined) return null
        break
      case 'collect_receivable':
        if (data.debtor === undefined) return null
        break
      case 'mark_paid':
        if (data.title === undefined) return null
        break
      case 'query_movements':
        if (data.queryKind === undefined) return null
        break
    }
  }
  const checked = parseAndValidateLocalOutput(task, JSON.stringify(data))
  return checked.ok ? checked.data : null
}
