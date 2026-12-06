/**
 * Frozen benchmark and characterization fixtures.
 *
 * Everything here is deterministic: no `Date.now()`, no randomness and no
 * locale-dependent formatting. The sample state is produced by the *immutable
 * baseline snapshot* (`/tmp/opencode/sanquincena-baseline`, HEAD fe2e4c7), not
 * by the repo under optimization, so the input of every measurement stays
 * fixed while other tracks edit `src/**`.
 *
 * Exposed shapes (see PERFORMANCE_PLAN.md §1.1):
 * - sample     7 rules, 1 debt, 1 receivable, 2 ledger entries.
 * - stress     sample + 60 rules, 20 debts, 40 receivables, 800 ledger entries,
 *              300 paid occurrences/snapshots and exactly 256_793 bytes of JSON.
 * - exceptions sample + 73 rules + 400 exceptions (finding A-3).
 *
 * Override the snapshot location with `SANQUINCENA_BASELINE`. When the snapshot
 * is missing the module falls back to the repo copy; that fallback is only for
 * portability and must never be used to generate goldens.
 */
import type {
  Debt,
  FinancialState,
  LedgerEntry,
  MovementRule,
  OccurrenceException,
  Receivable,
} from '../src/domain/types'

export const TODAY_ISO = '2026-12-05'

export const BASELINE_ROOT =
  process.env.SANQUINCENA_BASELINE?.trim() || '/tmp/opencode/sanquincena-baseline'

export const STRESS_JSON_BYTES = 256_793

interface BackupModule {
  createSampleFinancialState(todayISO: string): FinancialState
}

interface FormatModule {
  addDaysISO(dateISO: string, days: number): string
}

async function importModule<T>(preferred: string, fallback: string): Promise<T> {
  try {
    return (await import(preferred)) as T
  } catch {
    return (await import(fallback)) as T
  }
}

const backup = await importModule<BackupModule>(
  `${BASELINE_ROOT}/src/domain/backup.ts`,
  '../src/domain/backup',
)
const format = await importModule<FormatModule>(
  `${BASELINE_ROOT}/src/domain/format.ts`,
  '../src/domain/format',
)

function addDays(dateISO: string, days: number): string {
  return format.addDaysISO(dateISO, days)
}

function addMonthsClamped(dateISO: string, deltaMonths: number, dayOfMonth: number): string {
  const [year, month] = dateISO.split('-').map(Number) as [number, number, number]
  const base = new Date(Date.UTC(year, month - 1 + deltaMonths, 1))
  const lastDay = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate()
  const day = Math.min(dayOfMonth, lastDay)
  const y = String(base.getUTCFullYear()).padStart(4, '0')
  const m = String(base.getUTCMonth() + 1).padStart(2, '0')
  const d = String(day).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

/** Deterministic COP grouping; never depends on ICU locale data. */
function groupedCOP(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key])
    }
  }
  return value
}

/** Deep clone for callers that need to mutate a frozen fixture. */
export function cloneState(state: FinancialState): FinancialState {
  return structuredClone(state)
}

const STRESS_START_ISO = addDays(TODAY_ISO, -400)

function buildExtraRules(count: number, prefix: string, monthlyOnly: boolean): MovementRule[] {
  const rules: MovementRule[] = []
  for (let i = 0; i < count; i += 1) {
    const n = String(i + 1).padStart(2, '0')
    const frequency = monthlyOnly ? 'monthly' : (['weekly', 'biweekly', 'monthly'] as const)[i % 3]!
    const rule: MovementRule = {
      id: prefix === 'exc' ? `x${i + 1}` : `s${i + 1}`,
      title: prefix === 'exc' ? `X${n}` : `E${n}`,
      kind: i % 3 === 1 ? 'income' : 'expense',
      amount: 45_000 + (i % 20) * 7_500,
      frequency,
      startDateISO: STRESS_START_ISO,
      pocketId: i % 5 === 0 ? 'remunerated' : 'operating',
      category: `c${i % 6}`,
      active: true,
    }
    if (frequency === 'monthly') rule.dayOfMonth = (i % 28) + 1
    rules.push(rule)
  }
  return rules
}

function buildDebts(count: number): Debt[] {
  const debts: Debt[] = []
  for (let i = 0; i < count; i += 1) {
    const n = String(i + 1).padStart(2, '0')
    debts.push({
      id: `d${i + 1}`,
      name: `Deuda ${n}`,
      kind: i % 2 === 0 ? 'credit_card' : 'loan',
      balance: 1_200_000 + i * 175_000,
      monthlyPayment: 180_000 + (i % 7) * 25_000,
      annualRateEA: 0.18 + (i % 5) * 0.015,
      cutoffDay: (i % 27) + 1,
      paymentDay: ((i + 4) % 27) + 1,
      extraPayments: [],
      active: true,
    })
  }
  return debts
}

function buildReceivables(count: number, prefix: string): Receivable[] {
  const receivables: Receivable[] = []
  for (let i = 0; i < count; i += 1) {
    const n = String(i + 1).padStart(3, '0')
    receivables.push({
      id: prefix === 'exc' ? `xr${i + 1}` : `r${i + 1}`,
      debtor: `Contacto ${n}`,
      title: `Cobro ${n}`,
      amount: 85_000 + (i % 11) * 12_500,
      expectedDateISO: addDays(TODAY_ISO, (i % 90) + 3),
      includedInProjection: true,
      collected: false,
    })
  }
  return receivables
}

/**
 * Deterministic ledger generator. It deliberately includes every entry kind and
 * both reversal kinds so characterization covers `findOpen*` and
 * `ledgerBalanceDeltas`.
 */
function buildLedgerEntries(
  total: number,
  rules: readonly MovementRule[],
  debts: readonly Debt[],
  receivables: readonly Receivable[],
  paidKeys: readonly string[],
): LedgerEntry[] {
  const sampleCount = 2
  const entries: LedgerEntry[] = []
  const last: Record<string, string> = {}
  for (let i = sampleCount; i < total; i += 1) {
    const n = i + 1
    const id = `l${n}`
    const slot = i % 10
    const effectiveDateISO = addDays(STRESS_START_ISO, Math.floor(i / 2))
    const base = {
      id,
      effectiveDateISO,
      recordedDateISO: effectiveDateISO,
      cashAffected: true,
      category: '',
    }
    let entry: LedgerEntry
    if (slot === 0) {
      entry = {
        ...base,
        kind: 'rule_payment',
        amount: -[30_000, 12_000, 8_000][Math.floor(i / 10) % 3]!,
        operatingDelta: -[30_000, 12_000, 8_000][Math.floor(i / 10) % 3]!,
        remuneratedDelta: 0,
        title: ['Mercado', 'Transporte', 'Cafe'][Math.floor(i / 10) % 3]!,
        sourceId: rules[i % rules.length]!.id,
        occurrenceKey: paidKeys[i % paidKeys.length]!,
      }
      last.rule = id
    } else if (slot === 1) {
      entry = {
        ...base,
        kind: 'debt_payment',
        amount: -(55_000 + i),
        operatingDelta: -(55_000 + i),
        remuneratedDelta: 0,
        title: `q${n}`,
        sourceId: debts[i % debts.length]!.id,
      }
      last.debt = id
    } else if (slot === 2) {
      entry = {
        ...base,
        kind: 'receivable_collection',
        amount: 33_000 + i,
        operatingDelta: 33_000 + i,
        remuneratedDelta: 0,
        title: `Cobro ${n}`,
        sourceId: receivables[i % receivables.length]!.id,
      }
      last.receivable = id
    } else if (slot === 3) {
      entry = {
        ...base,
        kind: 'pocket_transfer',
        amount: 0,
        operatingDelta: -25_000,
        remuneratedDelta: 25_000,
        title: `t${n}`,
        category: 'Transferencia',
      }
    } else if (slot === 4) {
      entry = {
        ...base,
        kind: 'yield_accrual',
        amount: 1_200 + i,
        operatingDelta: 0,
        remuneratedDelta: 0,
        cashAffected: false,
        title: `y${n}`,
        category: 'Rendimientos',
      }
    } else if (slot === 5) {
      entry = {
        ...base,
        kind: 'balance_adjustment',
        amount: 9_000,
        operatingDelta: 9_000,
        remuneratedDelta: 0,
        title: `a${n}`,
        category: 'Ajuste',
      }
    } else if (slot === 6) {
      entry = {
        ...base,
        kind: 'rule_payment_reversal',
        amount: 12_000 + i,
        operatingDelta: 12_000 + i,
        remuneratedDelta: 0,
        title: `rm${n}`,
        ...(Math.floor(i / 10) % 3 === 0 && last.rule !== undefined
          ? { reversesId: last.rule }
          : {}),
      }
    } else if (slot === 7) {
      entry = {
        ...base,
        kind: 'debt_payment_reversal',
        amount: 55_000 + i,
        operatingDelta: 55_000 + i,
        remuneratedDelta: 0,
        title: `rq${n}`,
        ...(Math.floor(i / 10) % 3 === 0 && last.debt !== undefined
          ? { reversesId: last.debt }
          : {}),
      }
    } else if (slot === 8) {
      entry = {
        ...base,
        kind: 'receivable_collection_reversal',
        amount: -(33_000 + i),
        operatingDelta: -(33_000 + i),
        remuneratedDelta: 0,
        title: `rc${n}`,
        ...(Math.floor(i / 10) % 3 === 0 && last.receivable !== undefined
          ? { reversesId: last.receivable }
          : {}),
      }
    } else {
      entry = {
        ...base,
        kind: 'opening_balance',
        amount: 500_000,
        operatingDelta: 500_000,
        remuneratedDelta: 0,
        title: `s${n}`,
        category: 'Apertura',
      }
    }
    entries.push(entry)
  }
  return entries
}

function buildPaidOccurrences(
  rules: readonly MovementRule[],
  perRule: number,
): {
  paidOccurrenceKeys: Record<string, boolean>
  paidOccurrenceSnapshots: NonNullable<FinancialState['paidOccurrenceSnapshots']>
  keys: string[]
} {
  const paidOccurrenceKeys: Record<string, boolean> = {}
  const paidOccurrenceSnapshots: NonNullable<FinancialState['paidOccurrenceSnapshots']> = {}
  const keys: string[] = []
  for (let r = 0; r < rules.length; r += 1) {
    const rule = rules[r]!
    for (let j = 0; j < perRule; j += 1) {
      const dateISO = addDays(TODAY_ISO, -(12 + j * 30 + (r % 20)))
      const key = `${rule.id}:${dateISO}`
      keys.push(key)
      paidOccurrenceKeys[key] = true
      paidOccurrenceSnapshots[key] = {
        title: rule.title,
        category: rule.category,
        kind: rule.kind,
        amount: rule.kind === 'income' ? rule.amount : -rule.amount,
        pocketId: rule.pocketId,
        scheduledDateISO: dateISO,
      }
    }
  }
  return { paidOccurrenceKeys, paidOccurrenceSnapshots, keys }
}

export function buildSampleState(): FinancialState {
  return backup.createSampleFinancialState(TODAY_ISO)
}

export interface StressBuild {
  state: FinancialState
  /** JSON length before the deterministic filler. */
  rawJsonBytes: number
  jsonBytes: number
}

export function buildStress(): StressBuild {
  const sample = backup.createSampleFinancialState(TODAY_ISO)
  const rules = [...sample.rules, ...buildExtraRules(60, 'stress', false)]
  const debts = [...sample.debts, ...buildDebts(20)]
  const receivables = [...sample.receivables, ...buildReceivables(40, 'stress')]
  const paid = buildPaidOccurrences(rules.slice(sample.rules.length), 5)
  const ledger = [
    ...(sample.ledger ?? []),
    ...buildLedgerEntries(802, rules, debts, receivables, paid.keys),
  ]

  const state: FinancialState = {
    ...sample,
    rules,
    debts,
    receivables,
    ledger,
    exceptions: {},
    paidOccurrenceKeys: paid.paidOccurrenceKeys,
    paidOccurrenceSnapshots: paid.paidOccurrenceSnapshots,
  }

  const rawJsonBytes = byteLength(JSON.stringify(state))
  // `lastReconciledAt` is metadata the projection never reads. Filling it with a
  // documented ASCII run makes the frozen JSON size exact without touching
  // balances, rules, events or validation.
  state.lastReconciledAt = ''
  const remaining = STRESS_JSON_BYTES - byteLength(JSON.stringify(state))
  if (remaining < 0) {
    throw new Error(
      `Stress fixture already has ${rawJsonBytes} bytes; cannot pad to ${STRESS_JSON_BYTES}.`,
    )
  }
  state.lastReconciledAt = 'x'.repeat(remaining)
  const jsonBytes = byteLength(JSON.stringify(state))
  if (jsonBytes !== STRESS_JSON_BYTES) {
    throw new Error(`Stress fixture is ${jsonBytes} bytes, expected ${STRESS_JSON_BYTES}.`)
  }
  return { state, rawJsonBytes, jsonBytes }
}

/** 80 rules + 400 exceptions: the A-3 scenario. */
export function buildExceptionsState(): FinancialState {
  const sample = backup.createSampleFinancialState(TODAY_ISO)
  const extra = buildExtraRules(73, 'exc', true)
  const rules = [...sample.rules, ...extra]
  const exceptions: Record<string, OccurrenceException> = {}
  for (let i = 0; i < 400; i += 1) {
    const rule = extra[i % extra.length]!
    const monthOffset = -(Math.floor(i / extra.length) + 1)
    const originalDateISO = addMonthsClamped(TODAY_ISO, monthOffset, rule.dayOfMonth ?? 15)
    const key = `${rule.id}:${originalDateISO}`
    const exception: OccurrenceException = {
      key,
      ruleId: rule.id,
      originalDateISO,
    }
    if (i % 4 === 0) exception.skipped = true
    if (i % 4 === 1) exception.overrideAmount = 12_000 + i
    if (i % 4 === 2) exception.overrideDateISO = addDays(originalDateISO, 1)
    if (i % 4 === 3) exception.overrideTitle = `Ajuste ${i}`
    exceptions[key] = exception
  }
  return { ...sample, rules, exceptions }
}

/**
 * Ledger stress of an arbitrary size, anchored on the sample state. Used for
 * recurrence: 802 entries (stress) and 2 000 entries (plan §1.1).
 */
export function buildLedgerState(totalEntries: number): FinancialState {
  const sample = backup.createSampleFinancialState(TODAY_ISO)
  const rules = [...sample.rules, ...buildExtraRules(60, 'stress', false)]
  const debts = [...sample.debts, ...buildDebts(20)]
  const receivables = [...sample.receivables, ...buildReceivables(40, 'stress')]
  const paid = buildPaidOccurrences(rules.slice(sample.rules.length), 5)
  const ledger = [
    ...(sample.ledger ?? []),
    ...buildLedgerEntries(totalEntries, rules, debts, receivables, paid.keys),
  ]
  return {
    ...sample,
    rules,
    debts,
    receivables,
    ledger,
    paidOccurrenceKeys: paid.paidOccurrenceKeys,
    paidOccurrenceSnapshots: paid.paidOccurrenceSnapshots,
  }
}

const stressBuilt = buildStress()
export const sampleState = deepFreeze(buildSampleState())
export const stressState = deepFreeze(stressBuilt.state)
export const exceptionsState = deepFreeze(buildExceptionsState())
export const stressJson = JSON.stringify(stressState)
export const stressBuild = deepFreeze({
  rawJsonBytes: stressBuilt.rawJsonBytes,
  jsonBytes: STRESS_JSON_BYTES,
})

/** Canonical Bancolombia purchase SMS (same template used by inbox tests). */
export const bancolombiaSms =
  'Bancolombia: Compraste COP3.200,00 en NOVAVENTA con tu T.Cred *1234, el 02/09/2026 a las 17:47. Si tienes dudas, encuentranos aqui: 6010000000 o 018000000000. Estamos cerca.'

/** 60-line till receipt: header + 48 items + totals. */
function buildReceipt60Lines(): string {
  const lines = [
    'ALMACENES EXITO S.A.',
    'NIT 890.900.608-9',
    'FACTURA ELECTRONICA DE VENTA',
    'Fecha: 05/12/2026 14:32',
    'CAJA 12',
    'CAJERO 07',
    '************************',
  ]
  for (let i = 1; i <= 47; i += 1) {
    lines.push(
      `PRODUCTO ${String(i).padStart(2, '0')} ${(1_500 + i * 137).toLocaleString('es-CO')}`,
    )
  }
  lines.push(
    'SUBTOTAL 184.315',
    'IVA 35.020',
    'TOTAL 219.335',
    'EFECTIVO 250.000',
    'CAMBIO 30.665',
    'GRACIAS POR SU COMPRA',
  )
  return lines.join('\n')
}

/** 300-line OCR dump: 10 header lines + 285 item lines + totals. */
function buildOcr300Lines(): string {
  const lines: string[] = []
  for (let i = 1; i <= 10; i += 1) {
    lines.push(
      i === 1 ? 'RESTAURANTE EL PATIO' : `LINEA DE ENCABEZADO ${String(i).padStart(2, '0')}`,
    )
  }
  for (let i = 1; i <= 285; i += 1) {
    lines.push(`ITEM OCR ${String(i).padStart(3, '0')} ${groupedCOP(900 + i * 53)}`)
  }
  lines.push(
    'FECHA 05/12/2026',
    'SUBTOTAL 228.045',
    'IVA 43.328',
    'PROPINA 10.000',
    'TOTAL A PAGAR 281.373',
  )
  return lines.join('\n')
}

function repeatToBytes(unit: string, target: number): string {
  let text = ''
  while (byteLength(text + unit) <= target) text += unit
  return text + ' '.repeat(target - byteLength(text))
}

const CHAT_UNIT = 'gasté 45.500 en el supermercado del barrio y pagué con la tarjeta. '

/** Chat text of exactly 1 905 bytes (1.86 KiB), 12 repetitions of a phrase. */
export const chatText1860 = repeatToBytes(CHAT_UNIT, 1_905)
/** Chat text of exactly 10 240 bytes (10 KiB). */
export const chatText10k = repeatToBytes(CHAT_UNIT, 10_240)

export const textFixtures = deepFreeze({
  bancolombiaSms,
  receipt60Lines: buildReceipt60Lines(),
  ocr300Lines: buildOcr300Lines(),
  chatText1860,
  chatText10k,
})

export const receiptFixtures = deepFreeze({
  tirilla: `
      ALMACENES EXITO S.A.
      NIT 890.900.608-9
      FACTURA ELECTRONICA DE VENTA
      Fecha: 05/12/2026 14:32
      CAJA 12
      LECHE 4.500
      PAN 3.200
      SUBTOTAL 7.700
      IVA 1.463
      TOTAL 9.163
      EFECTIVO 10.000
      CAMBIO 837
    `,
  bankCapture: `
      Nequi
      Enviaste $ 50.000
      a Juan Pérez
      Cuenta *1234
      05/12/2026 09:41
    `,
  movementList: `
      Bancolombia
      Cuenta de ahorros *5678
      Transacción
      Compra en EXITO $ 50.000
      05/12/2026
      Pago PSE $ 200.000
      05/12/2026
    `,
  splitMonth: `
      Comprobante de pago
      Envío Realizado
      Para
      Jhon Alexander Calle Chavarria
      ¿Cuánto?
      $ 60.000,00
      Número Nequi
      313 749 7463
      Fecha
      01 de ic
      bre de 2026 a las 12:27 p. m.
    `,
  empty: '   \n  \n',
})

export const inboxFixtures = deepFreeze({
  purchase: bancolombiaSms,
  transfer:
    'Bancolombia: Transferiste $30,000.00 desde tu cuenta *5678 a la cuenta *9876543210 el 10/09/26 a las 17:38. ¿Dudas? Llamanos al 018000000000. Estamos cerca.',
  cardPayment:
    'Bancolombia: Pagaste $ 120.000 de tu tarjeta de crédito *4321 el 05/12/26 a las 19:12. Gracias.',
  rejectedOtp: 'Bancolombia: Tu clave dinámica es 837261. No la compartas con nadie.',
  usAmount:
    'Bancolombia: Recibiste un pago de Nomina de EMPRESA SA por $1,750,000.00 en tu cuenta de Ahorros el 05/09/2026 a las 09:49. Si tienes dudas, llamanos al 018000000000. A tu lado siempre.',
})

/** Sanity checks that keep the frozen contracts honest at import time. */
if (sampleState.rules.length !== 7) throw new Error('sample fixture must have 7 rules')
if ((sampleState.ledger ?? []).length !== 2) throw new Error('sample fixture must have 2 entries')
if (stressState.rules.length !== 67) throw new Error('stress fixture must have 67 rules')
if (stressState.debts.length !== 21) throw new Error('stress fixture must have 21 debts')
if (stressState.receivables.length !== 41)
  throw new Error('stress fixture must have 41 receivables')
if ((stressState.ledger ?? []).length !== 802)
  throw new Error('stress fixture must have 802 entries')
if (Object.keys(stressState.paidOccurrenceKeys).length !== 300) {
  throw new Error('stress fixture must have 300 paid occurrences')
}
if (exceptionsState.rules.length !== 80) throw new Error('exceptions fixture must have 80 rules')
if (Object.keys(exceptionsState.exceptions).length !== 400) {
  throw new Error('exceptions fixture must have 400 exceptions')
}
if (textFixtures.receipt60Lines.split('\n').length !== 60) {
  throw new Error('receipt fixture must have 60 lines')
}
if (textFixtures.ocr300Lines.split('\n').length !== 300) {
  throw new Error('OCR fixture must have 300 lines')
}
if (byteLength(textFixtures.chatText1860) !== 1_905) throw new Error('chat 1.86 KB mismatch')
if (byteLength(textFixtures.chatText10k) !== 10_240) throw new Error('chat 10 KB mismatch')
