/**
 * Track C microbenchmarks — algorithms, text extraction and lexical engine.
 *
 * Self-contained: the "before" implementation is imported from the frozen
 * baseline snapshot (/tmp/opencode/sanquincena-baseline, HEAD fe2e4c7) and the
 * "after" implementation from src/. Both run on the same frozen fixtures.
 *
 * Run: bun benchmarks/track-c.ts
 * Medians and p95 in milliseconds (desktop Bun, Linux x64). Three rounds are
 * interleaved (before, after, before, after, ...) and the median of the round
 * medians is reported to reduce JIT/thermal bias.
 */

import {
  findCategories as findCategoriesBefore,
  findFuzzyCategories as findFuzzyCategoriesBefore,
  findFuzzyKind as findFuzzyKindBefore,
} from '/tmp/opencode/sanquincena-baseline/src/domain/chat/lexicon'
import { parseChatMessage as parseChatBefore } from '/tmp/opencode/sanquincena-baseline/src/domain/chat/parse'
import { parseFollowUp as followUpBefore } from '/tmp/opencode/sanquincena-baseline/src/domain/chat/query/followUp'
import { analyzeReceipt as analyzeReceiptBefore } from '/tmp/opencode/sanquincena-baseline/src/domain/receipt/pipeline'
import { detectRecurrencePatterns as detectBefore } from '/tmp/opencode/sanquincena-baseline/src/domain/recurrence/detect'
import { createEmptyFinancialState } from '../src/domain/backup'
import {
  findCategories as findCategoriesAfter,
  findFuzzyCategories as findFuzzyCategoriesAfter,
  findFuzzyKind as findFuzzyKindAfter,
} from '../src/domain/chat/lexicon'
import { parseChatMessage as parseChatAfter } from '../src/domain/chat/parse'
import { parseFollowUp as followUpAfter } from '../src/domain/chat/query/followUp'
import type { QuerySpec } from '../src/domain/chat/query/types'
import { analyzeReceipt as analyzeReceiptAfter } from '../src/domain/receipt/pipeline'
import { detectRecurrencePatterns as detectAfter } from '../src/domain/recurrence/detect'
import type { FinancialState, LedgerEntry } from '../src/domain/types'

const TODAY = '2026-12-05'

// ---------------------------------------------------------------------------
// Frozen fixtures
// ---------------------------------------------------------------------------

const PHRASE =
  'me pagaron el salario de la quincena y gaste 45 mil en el almuerzo con mis amigos ayer en el restaurante de la esquina luego pague el arriendo de 1.200.000 que vence cada mes y compre mercado por 350 mil pesos '

function padTo(text: string, size: number): string {
  let out = ''
  while (out.length < size) out += text
  out = out.slice(0, size)
  const lastSpace = out.lastIndexOf(' ')
  return lastSpace > size - 40 ? out.slice(0, lastSpace) : out
}

const SHORT_TEXT = 'gaste 45 mil en uber ayer'
const TEXT_1860 = padTo(PHRASE, 1860)
const TEXT_10240 = padTo(PHRASE, 10240)

const FUZZY_WORDS =
  'ventana escritorio pantalla teclado lampara sillón alfombra cortina balcón terraza pasillo garaje jardin mueble estante cuaderno lapicero mochila chaqueta zapatero nevera lavadora secadora horno microondas licuadora tostadora'
const FUZZY_TEXT = `${FUZZY_WORDS} almuerso mercdo restaurnte trnasporte farmcaia supermercardo arriendoo`
const FUZZY_KIND_TEXT = `${FUZZY_WORDS} gase gastte paguue recivi`

const BASE_QUERY: QuerySpec = {
  kind: 'movements',
  movementKind: 'expense',
  scope: 'paid',
  period: {
    id: 'this_month',
    startISO: '2026-12-01',
    endISO: '2026-12-05',
    label: 'Diciembre',
    direction: 'current',
  },
  category: 'Comida',
}

const FOLLOW_UP_HEAVY = 'compáralo con el mismo mes del año pasado en comida'
const FOLLOW_UP_LIGHT = 'y el mes pasado en transporte'

function statementLines(lineCount: number): string[] {
  const lines = ['RESUMEN DE CUENTA', 'BANCOLOMBIA', 'PERIODO 01/11/2026 AL 30/11/2026']
  for (let index = 0; index < lineCount; index += 1) {
    const day = String((index % 28) + 1).padStart(2, '0')
    const month = String((index % 11) + 1).padStart(2, '0')
    const amount = 45_900 + ((index * 1_337) % 500_000)
    lines.push(`${day}/${month}/2026 COMPRA POS EXITO ${amount.toLocaleString('es-CO')}`)
  }
  return lines
}

function receiptLines(itemCount: number): string[] {
  const lines = [
    'RESTAURANTE EL PATIO',
    'NIT 901.234.567-8',
    'FACTURA ELECTRONICA DE VENTA',
    'Fecha 04/12/2026 20:15',
    'MESA 3',
  ]
  for (let index = 0; index < itemCount; index += 1) {
    const amount = 1000 + ((index * 337) % 50_000)
    lines.push(`PRODUCTO ${index + 1} ${amount.toLocaleString('es-CO')}`)
  }
  lines.push(
    'SUBTOTAL 900.000',
    'IVA 171.000',
    'PROPINA 20.000',
    'TOTAL A PAGAR 1.091.000',
    'TARJETA DEBITO *1234',
    'GRACIAS POR SU COMPRA',
  )
  return lines
}

function receiptInput(lineCount: number) {
  return {
    text: receiptLines(lineCount).join('\n'),
    todayISO: TODAY,
    receivedAtISO: '2026-12-05T15:30:00.000Z',
  }
}

const RECEIPT_300 = receiptInput(292)
const RECEIPT_600 = receiptInput(592)
const STATEMENT_INPUT = {
  text: statementLines(300).join('\n'),
  todayISO: TODAY,
  receivedAtISO: '2026-12-05T15:30:00.000Z',
}

function addDaysISO(dateISO: string, days: number): string {
  const [year, month, day] = dateISO.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day! + days))
  return date.toISOString().slice(0, 10)
}

/**
 * 2 000 ledger entries: 20 monthly series x6, 20 weekly series x8 and 1 720
 * one-off movements. This is the realistic mix the recurrence provider sees.
 */
function recurrenceState(totalEntries: number): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  const entries: LedgerEntry[] = []
  let id = 0
  const push = (title: string, dateISO: string, amount: number, category = 'Servicios') => {
    entries.push({
      id: `le-${++id}`,
      kind: 'rule_payment',
      effectiveDateISO: dateISO,
      recordedDateISO: dateISO,
      amount,
      operatingDelta: amount,
      remuneratedDelta: 0,
      cashAffected: true,
      title,
      category,
    })
  }

  for (let series = 0; series < 20; series += 1) {
    for (let index = 0; index < 6; index += 1) {
      push(
        `Mensual ${series + 1}`,
        addDaysISO('2025-01-05', index * 30 + (series % 3)),
        -100_000 - series * 1_000 - (index % 2) * 300,
      )
    }
  }
  for (let series = 0; series < 20; series += 1) {
    for (let index = 0; index < 8; index += 1) {
      push(
        `Semanal ${series + 1}`,
        addDaysISO('2025-01-06', index * 7 + (series % 2)),
        -20_000 - series * 100 - (index % 2) * 50,
      )
    }
  }
  while (entries.length < totalEntries) {
    const index = entries.length
    push(
      `Compra ocasional ${index + 1}`,
      addDaysISO('2025-01-02', index % 350),
      -1_000 - (index % 97),
      'Variables',
    )
  }
  state.ledger = entries
  return state
}

const RECURRENCE_STATE = recurrenceState(2000)

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

interface Stats {
  median: number
  p95: number
}

function medianOf(samples: number[]): number {
  samples.sort((left, right) => left - right)
  const middle = Math.floor(samples.length / 2)
  return samples.length % 2 === 1 ? samples[middle]! : (samples[middle - 1]! + samples[middle]!) / 2
}

function p95Of(samples: number[]): number {
  const sorted = [...samples].sort((left, right) => left - right)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!
}

function measureOnce(fn: () => unknown, iterations: number): number[] {
  const samples: number[] = []
  for (let index = 0; index < iterations; index += 1) {
    const start = performance.now()
    fn()
    samples.push(performance.now() - start)
  }
  return samples
}

interface Scenario {
  name: string
  before: () => unknown
  after: () => unknown
  iterations?: number
}

const scenarios: Scenario[] = [
  {
    name: 'parseChatMessage corto',
    before: () => parseChatBefore(SHORT_TEXT, { todayISO: TODAY }),
    after: () => parseChatAfter(SHORT_TEXT, { todayISO: TODAY }),
  },
  {
    name: 'parseChatMessage 1,86 KB',
    before: () => parseChatBefore(TEXT_1860, { todayISO: TODAY }),
    after: () => parseChatAfter(TEXT_1860, { todayISO: TODAY }),
  },
  {
    name: 'parseChatMessage 10 KB',
    before: () => parseChatBefore(TEXT_10240, { todayISO: TODAY }),
    after: () => parseChatAfter(TEXT_10240, { todayISO: TODAY }),
    iterations: 20,
  },
  {
    name: 'findCategories 1,86 KB',
    before: () => findCategoriesBefore(TEXT_1860),
    after: () => findCategoriesAfter(TEXT_1860),
  },
  {
    name: 'findFuzzyCategories',
    before: () => findFuzzyCategoriesBefore(FUZZY_TEXT),
    after: () => findFuzzyCategoriesAfter(FUZZY_TEXT),
    iterations: 200,
  },
  {
    name: 'findFuzzyKind',
    before: () => findFuzzyKindBefore(FUZZY_KIND_TEXT),
    after: () => findFuzzyKindAfter(FUZZY_KIND_TEXT),
    iterations: 200,
  },
  {
    name: 'parseFollowUp comparación pesada',
    before: () => followUpBefore(FOLLOW_UP_HEAVY, BASE_QUERY, TODAY),
    after: () => followUpAfter(FOLLOW_UP_HEAVY, BASE_QUERY, TODAY),
  },
  {
    name: 'parseFollowUp ligero',
    before: () => followUpBefore(FOLLOW_UP_LIGHT, BASE_QUERY, TODAY),
    after: () => followUpAfter(FOLLOW_UP_LIGHT, BASE_QUERY, TODAY),
  },
  {
    name: 'analyzeReceipt recibo 300 líneas',
    before: () => analyzeReceiptBefore(RECEIPT_300),
    after: () => analyzeReceiptAfter(RECEIPT_300),
    iterations: 40,
  },
  {
    name: 'analyzeReceipt recibo 600 líneas',
    before: () => analyzeReceiptBefore(RECEIPT_600),
    after: () => analyzeReceiptAfter(RECEIPT_600),
    iterations: 30,
  },
  {
    name: 'analyzeReceipt extracto 300 líneas',
    before: () => analyzeReceiptBefore(STATEMENT_INPUT),
    after: () => analyzeReceiptAfter(STATEMENT_INPUT),
    iterations: 60,
  },
  {
    name: 'detectRecurrencePatterns 2000 asientos',
    before: () => detectBefore(RECURRENCE_STATE, TODAY),
    after: () => detectAfter(RECURRENCE_STATE, TODAY),
    iterations: 15,
  },
]

console.log('Track C — before (baseline fe2e4c7) vs after (working tree)\n')
console.log(
  'scenario'.padEnd(42) +
    'before'.padStart(10) +
    'after'.padStart(10) +
    'change'.padStart(10) +
    '  equal',
)

interface Row {
  name: string
  before: Stats
  after: Stats
  equal: boolean
}

const rows: Row[] = []
const ROUNDS = 3
const WARMUPS = 5

for (const scenario of scenarios) {
  const iterations = scenario.iterations ?? 30
  for (let index = 0; index < WARMUPS; index += 1) {
    scenario.before()
    scenario.after()
  }

  const beforeSamples: number[] = []
  const afterSamples: number[] = []
  for (let round = 0; round < ROUNDS; round += 1) {
    beforeSamples.push(...measureOnce(scenario.before, iterations))
    afterSamples.push(...measureOnce(scenario.after, iterations))
  }

  const before: Stats = { median: medianOf(beforeSamples), p95: p95Of(beforeSamples) }
  const after: Stats = { median: medianOf(afterSamples), p95: p95Of(afterSamples) }
  const equal = JSON.stringify(scenario.before()) === JSON.stringify(scenario.after())
  rows.push({ name: scenario.name, before, after, equal })
  const delta = ((after.median - before.median) / before.median) * 100
  console.log(
    scenario.name.padEnd(42) +
      before.median.toFixed(3).padStart(10) +
      after.median.toFixed(3).padStart(10) +
      `${delta.toFixed(0)}%`.padStart(10) +
      `  ${equal ? 'yes' : 'NO'}`,
  )
}

console.log('\np95 (ms):')
console.log('scenario'.padEnd(42) + 'before'.padStart(10) + 'after'.padStart(10))
for (const row of rows) {
  console.log(
    row.name.padEnd(42) +
      row.before.p95.toFixed(3).padStart(10) +
      row.after.p95.toFixed(3).padStart(10),
  )
}

const mismatch = rows.filter((row) => !row.equal)
if (mismatch.length > 0) {
  console.error(`\nOutput mismatch on: ${mismatch.map((row) => row.name).join(', ')}`)
  process.exitCode = 1
}
