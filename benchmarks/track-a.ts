/**
 * Track A benchmark: projection, local document load and a synthetic commit.
 *
 * Self-contained on purpose (no benchmarks/lib.ts). Run:
 *   bun benchmarks/track-a.ts
 *   SANQUINCENA_ROOT=/tmp/opencode/sanquincena-baseline bun benchmarks/track-a.ts
 */
import { performance } from 'node:perf_hooks'

const root = (process.env.SANQUINCENA_ROOT ?? new URL('..', import.meta.url).pathname).replace(
  /\/+$/,
  '',
)
const src = `${root}/src`

const { createEmptyFinancialState, createSampleFinancialState } = (await import(
  `${src}/domain/backup.ts`
)) as typeof import('../src/domain/backup')
const { addDaysISO } = (await import(
  `${src}/domain/format.ts`
)) as typeof import('../src/domain/format')
const { projectCashFlow } = (await import(
  `${src}/domain/projection.ts`
)) as typeof import('../src/domain/projection')
const { detectRecurrencePatterns } = (await import(
  `${src}/domain/recurrence/detect.ts`
)) as typeof import('../src/domain/recurrence/detect')
const { loadFinancialState, FINANCIAL_STATE_KEY } = (await import(
  `${src}/storage/repository.ts`
)) as typeof import('../src/storage/repository')
const { createMemoryStore } = (await import(
  `${src}/storage/kv.ts`
)) as typeof import('../src/storage/kv')
const { SCHEMA_VERSION } = (await import(
  `${src}/domain/types.ts`
)) as typeof import('../src/domain/types')
type FinancialState = import('../src/domain/types').FinancialState
type MovementRule = import('../src/domain/types').MovementRule

const TODAY = '2026-01-01'
const YEAR_DAYS = 365

function monthlyRule(index: number): MovementRule {
  return {
    id: `rule-${index}`,
    title: `Movimiento ${index}`,
    kind: index % 3 === 0 ? 'income' : 'expense',
    amount: 120_000 + index * 1_000,
    frequency: 'monthly',
    startDateISO: '2024-01-01',
    dayOfMonth: (index % 28) + 1,
    pocketId: index % 5 === 0 ? 'remunerated' : 'operating',
    category: index % 2 === 0 ? 'Hogar' : 'Ingresos',
    active: true,
  }
}

function addMonthsClamped(dateISO: string, deltaMonths: number, dayOfMonth: number): string {
  const [year, month] = dateISO.split('-').map(Number) as [number, number]
  const base = new Date(Date.UTC(year, month - 1 + deltaMonths, 1))
  const lastDay = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate()
  const day = Math.min(dayOfMonth, lastDay)
  return `${String(base.getUTCFullYear()).padStart(4, '0')}-${String(
    base.getUTCMonth() + 1,
  ).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function extraExceptionRule(index: number): MovementRule {
  return {
    id: `exc-rule-${index}`,
    title: `Movimiento extra ${index}`,
    kind: index % 2 === 0 ? 'expense' : 'income',
    amount: 80_000 + index * 1_000,
    frequency: 'monthly',
    startDateISO: '2024-01-01',
    dayOfMonth: (index % 28) + 1,
    pocketId: 'operating',
    category: 'Extra',
    active: true,
  }
}

/** Mirrors the frozen 80-rule + 400-exception fixture from the performance plan. */
function buildExceptionStressState(): FinancialState {
  const sample = createSampleFinancialState(TODAY)
  const extra = Array.from({ length: 73 }, (_, index) => extraExceptionRule(index))
  const state: FinancialState = { ...sample, rules: [...sample.rules, ...extra], exceptions: {} }
  for (let index = 0; index < 400; index++) {
    const rule = extra[index % extra.length]!
    const originalDateISO = addMonthsClamped(
      TODAY,
      -(Math.floor(index / extra.length) + 1),
      rule.dayOfMonth ?? 15,
    )
    const key = `${rule.id}:${originalDateISO}`
    const exception = { key, ruleId: rule.id, originalDateISO }
    if (index % 4 === 0) Object.assign(exception, { skipped: true })
    if (index % 4 === 1) Object.assign(exception, { overrideAmount: 12_000 + index })
    if (index % 4 === 2)
      Object.assign(exception, { overrideDateISO: addDaysISO(originalDateISO, 1) })
    if (index % 4 === 3) Object.assign(exception, { overrideTitle: `Ajuste ${index}` })
    state.exceptions[key] = exception
  }
  return state
}

function buildStressState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: 4_500_000,
      rateEA: 0,
      system: true,
      createdAtISO: TODAY,
    },
    {
      id: 'remunerated',
      name: 'Bolsillo remunerado',
      balance: 2_400_000,
      rateEA: 0.12,
      createdAtISO: TODAY,
    },
  ]
  state.liquidityFloor = 800_000

  state.rules = Array.from({ length: 67 }, (_, index) => monthlyRule(index))
  for (const rule of state.rules) {
    rule.frequency = indexFrequency(rule)
  }

  state.debts = Array.from({ length: 21 }, (_, index) => ({
    id: `debt-${index}`,
    name: `Deuda ${index}`,
    kind: index % 2 === 0 ? 'credit_card' : 'loan',
    balance: 900_000 + index * 120_000,
    monthlyPayment: 180_000 + index * 5_000,
    annualRateEA: 0.18 + (index % 5) * 0.03,
    cutoffDay: (index % 20) + 1,
    paymentDay: (index % 25) + 1,
    extraPayments: [],
    active: true,
  }))

  state.receivables = Array.from({ length: 41 }, (_, index) => ({
    id: `rec-${index}`,
    debtor: `Persona ${index}`,
    title: `Cobro ${index}`,
    amount: 120_000 + index * 8_000,
    expectedDateISO: addDaysISO(TODAY, 5 + (index % 300)),
    includedInProjection: true,
    collected: false,
  }))

  state.ledger = Array.from({ length: 590 }, (_, index) => {
    const dateISO = addDaysISO('2025-01-02', index % 590)
    const amount = index % 2 === 0 ? 65_000 + index * 37 : -(48_000 + index * 29)
    return {
      id: `le-${index}`,
      kind: 'rule_payment' as const,
      effectiveDateISO: dateISO,
      recordedDateISO: dateISO,
      amount,
      operatingDelta: amount,
      remuneratedDelta: 0,
      cashAffected: true,
      title: `Pago histórico ${index}`,
      category: index % 2 === 0 ? 'Ingresos' : 'Hogar',
      sourceId: `rule-${index % 67}`,
      occurrenceKey: `rule-${index % 67}:${dateISO}`,
    }
  })

  state.paidOccurrenceKeys = {}
  state.paidOccurrenceSnapshots = {}
  for (let index = 0; index < 300; index++) {
    const rule = state.rules[index % state.rules.length]!
    const dateISO = addDaysISO('2025-02-01', index % 300)
    const key = `${rule.id}:${dateISO}`
    state.paidOccurrenceKeys[key] = true
    state.paidOccurrenceSnapshots[key] = {
      title: rule.title,
      category: rule.category,
      kind: rule.kind,
      amount: rule.kind === 'income' ? rule.amount : -rule.amount,
      pocketId: rule.pocketId,
      scheduledDateISO: dateISO,
      paidAtISO: dateISO,
    }
  }

  state.transfers = Array.from({ length: 12 }, (_, index) => ({
    id: `tr-${index}`,
    from: index % 2 === 0 ? ('operating' as const) : ('remunerated' as const),
    to: index % 2 === 0 ? ('remunerated' as const) : ('operating' as const),
    amount: 100_000 + index * 10_000,
    dateISO: addDaysISO(TODAY, 20 + index * 10),
  }))

  return state
}

function indexFrequency(rule: MovementRule): MovementRule['frequency'] {
  const index = Number(rule.id.slice('rule-'.length))
  if (index % 11 === 0) return 'weekly'
  if (index % 13 === 0) return 'once'
  if (index % 7 === 0) return 'semiannual'
  return 'monthly'
}

function buildRecurrenceState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: 1_000_000,
      rateEA: 0,
      system: true,
      createdAtISO: TODAY,
    },
    {
      id: 'remunerated',
      name: 'Bolsillo remunerado',
      balance: 0,
      rateEA: 0,
      createdAtISO: TODAY,
    },
  ]
  state.ledger = []
  // Mostly one-off titles (as real history tends to be) plus a short stable
  // series, matching the 2,000-entry baseline used for the commit benchmark.
  for (let index = 0; index < 1_990; index++) {
    const dateISO = addDaysISO('2024-01-01', index % 700)
    const amount = -(10_000 + ((index * 37) % 900_000))
    state.ledger.push({
      id: `unique-${index}`,
      kind: 'rule_payment',
      effectiveDateISO: dateISO,
      recordedDateISO: dateISO,
      amount,
      operatingDelta: amount,
      remuneratedDelta: 0,
      cashAffected: true,
      title: `Movimiento único ${index}`,
      category: 'Servicios',
      sourceId: `rule-${index}`,
    })
  }
  for (let occurrence = 0; occurrence < 10; occurrence++) {
    const dateISO = addDaysISO('2023-01-05', occurrence * 30)
    const amount = -35_000
    state.ledger.push({
      id: `series-${occurrence}`,
      kind: 'rule_payment',
      effectiveDateISO: dateISO,
      recordedDateISO: dateISO,
      amount,
      operatingDelta: amount,
      remuneratedDelta: 0,
      cashAffected: true,
      title: 'Servicio recurrente',
      category: 'Servicios',
      sourceId: 'rule-series',
    })
  }
  return state
}

interface BenchResult {
  name: string
  median: number
  p95: number
  size?: number
}

let sink: unknown

function bench(name: string, fn: () => unknown, iterations = 80, warmups = 15): BenchResult {
  for (let index = 0; index < warmups; index++) sink = fn()
  const samples: number[] = []
  for (let index = 0; index < iterations; index++) {
    Bun.gc(true)
    const started = performance.now()
    sink = fn()
    samples.push(performance.now() - started)
  }
  samples.sort((left, right) => left - right)
  const median = samples[Math.floor(samples.length / 2)]!
  const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))]!
  return { name, median, p95 }
}

function format(result: BenchResult): string {
  return `${result.name.padEnd(42)} median ${result.median.toFixed(3)} ms   p95 ${result.p95.toFixed(3)} ms`
}

const sample = createSampleFinancialState(TODAY)
const exceptionStress = buildExceptionStressState()
const exceptionBaseline = { ...exceptionStress, exceptions: {} }
const stress = buildStressState()
const recurrenceState = buildRecurrenceState()
const commitState = { ...stress, ledger: recurrenceState.ledger }

const stressJson = JSON.stringify(stress)
const loadStore = createMemoryStore({ [FINANCIAL_STATE_KEY]: stressJson })

const results: BenchResult[] = [
  bench('projection 365d sample', () =>
    projectCashFlow(sample, { startDateISO: TODAY, horizonDays: YEAR_DAYS }),
  ),
  bench('projection 365d stress', () =>
    projectCashFlow(stress, { startDateISO: TODAY, horizonDays: YEAR_DAYS }),
  ),
  bench('projection 365d 80 rules + 0 exceptions', () =>
    projectCashFlow(exceptionBaseline, { startDateISO: TODAY, horizonDays: YEAR_DAYS }),
  ),
  bench('projection 365d 80 rules + 400 exceptions', () =>
    projectCashFlow(exceptionStress, { startDateISO: TODAY, horizonDays: YEAR_DAYS }),
  ),
  bench('load local document 251 KB', () => loadFinancialState(loadStore, TODAY)),
  bench('detect recurrence 2000 ledger entries', () =>
    detectRecurrencePatterns(recurrenceState, TODAY),
  ),
  bench('synthetic commit (projection + recurrence)', () => {
    const projection = projectCashFlow(commitState, { startDateISO: TODAY, horizonDays: YEAR_DAYS })
    const patterns = detectRecurrencePatterns(commitState, TODAY)
    return patterns.length + projection.timelineEvents.length
  }),
  bench('synthetic commit without recurrence UI', () =>
    projectCashFlow(commitState, { startDateISO: TODAY, horizonDays: YEAR_DAYS }),
  ),
]

const stateSize = Buffer.byteLength(stressJson, 'utf8')
console.log(`Track A benchmark — root: ${root}`)
console.log(
  `load document: ${(stateSize / 1024).toFixed(1)} KB, ${stress.ledger?.length ?? 0} ledger entries`,
)
console.log(`schemaVersion: ${SCHEMA_VERSION}, sink: ${typeof sink}`)
for (const result of results) console.log(format(result))
