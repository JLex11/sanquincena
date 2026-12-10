/**
 * Track D benchmark — sidebar summary single-pass derivation.
 *
 * Measures `buildSidebarSummary` (src/state/sidebarSummary.ts) only: the
 * projection events and pay cycle are prebuilt once, outside the timed
 * region, exactly as `SidebarSummaryBridge` in AppSidebar supplies them as
 * inputs (`events: projection.timelineEvents`, `cycle: usePayCycle()`).
 *
 * Horizon: the app default path. `DEFAULT_PREFERENCES.defaultHorizonDays`
 * is 365 (src/storage/repository.ts) and `resolveProjectionHorizonDays`
 * (src/state/financialSelectors.ts) maps 365 to
 * `daysInTwelveMonthHorizon(TODAY_ISO)`, which is 365 for the frozen
 * TODAY_ISO (2026-12-05). That value — not a hardcoded 90 — feeds
 * `projectCashFlow` here, and the resolved number is printed below.
 *
 * Budgets: the frozen fixtures carry no budgets (`sampleState.budgets` and
 * `stressState.budgets` are undefined; `FinancialState.budgets` is
 * optional), so case 1 uses the small local sample list below. Case 2 uses
 * a stable empty array, which exercises the `budgets.length === 0` gate in
 * `buildSidebarSummary` (EMPTY_BUDGET_OVERVIEW, no budget sweep). Case 3
 * runs over the 10k ledger with a monthly salary rule added, so
 * `resolvePayCycle` yields previous paydays and the closing sweep is
 * active alongside 5 budgets.
 *
 * Self-contained harness in the track-b/track-c style (no benchmarks/lib.ts).
 * Run with: bun benchmarks/track-d-sidebar.ts
 */
import { buildBudgetOverview } from '../src/domain/budgets'
import { buildClosingSummary } from '../src/domain/closing'
import { buildCommitments } from '../src/domain/commitments'
import { daysInTwelveMonthHorizon } from '../src/domain/format'
import { resolvePayCycle } from '../src/domain/payCycle'
import { projectCashFlow } from '../src/domain/projection'
import { computeSafeToSpend } from '../src/domain/safeToSpend'
import type { Budget, FinancialState } from '../src/domain/types'
import { buildSidebarSummary, type SidebarSummaryInputs } from '../src/state/sidebarSummary'
import { buildLedgerState, stressState, TODAY_ISO } from './fixtures'

const WARMUPS = 5
const ITERATIONS = 30
const LEDGER_ENTRIES = 10_000

// App-default projection horizon (see header): 365 for TODAY_ISO.
const HORIZON_DAYS = daysInTwelveMonthHorizon(TODAY_ISO)

// Sample categories taken from the sample fixture's rules; the fixtures
// themselves define no budgets, so this local list stands in for the
// provider's `useBudgets()` value.
const SAMPLE_BUDGETS: readonly Budget[] = [
  { category: 'Vivienda', monthlyLimit: 1_500_000 },
  { category: 'Servicios', monthlyLimit: 400_000 },
  { category: 'Transporte', monthlyLimit: 300_000 },
  { category: 'Variables', monthlyLimit: 600_000 },
]

// Stable empty reference: SidebarSummaryInputs compare budgets by identity,
// and the app passes a stable list, never a fresh literal per call.
const EMPTY_BUDGETS: readonly Budget[] = []

const ACTIVE_BUDGETS: readonly Budget[] = [
  ...SAMPLE_BUDGETS,
  { category: 'Salud', monthlyLimit: 250_000 },
]

/** Adds a monthly salary rule so the cycle has previous paydays (closing). */
function stateWithSalaryCycle(base: FinancialState): FinancialState {
  return {
    ...base,
    rules: [
      ...base.rules,
      {
        id: 'bench-salary',
        title: 'Salario',
        kind: 'income',
        amount: 2_600_000,
        frequency: 'monthly',
        startDateISO: '2025-01-15',
        dayOfMonth: 15,
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
    ],
  }
}

function makeInputs(
  state: SidebarSummaryInputs['state'],
  budgets: readonly Budget[],
): SidebarSummaryInputs {
  const projection = projectCashFlow(state, {
    startDateISO: TODAY_ISO,
    horizonDays: HORIZON_DAYS,
  })
  if (projection.error !== undefined) {
    throw new Error(`projection failed for benchmark input: ${projection.error}`)
  }
  return {
    state,
    events: projection.timelineEvents,
    cycle: resolvePayCycle(state, undefined, TODAY_ISO),
    todayISO: TODAY_ISO,
    budgets,
    closingsSeen: undefined,
    inboxPendingCount: 3,
    receiptsOpenCount: 2,
  }
}

// ---------------------------------------------------------------------------
// Measurement helpers (track-b/track-c style)
// ---------------------------------------------------------------------------

interface Stats {
  median: number
  p95: number
  min: number
  max: number
}

let sink: unknown

function measure(run: () => unknown): Stats {
  for (let i = 0; i < WARMUPS; i++) sink = run()
  const samples: number[] = []
  for (let i = 0; i < ITERATIONS; i++) {
    const start = performance.now()
    sink = run()
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  const at = (ratio: number) =>
    samples[Math.min(samples.length - 1, Math.ceil(ratio * samples.length) - 1)]!
  return { median: at(0.5), p95: at(0.95), min: samples[0]!, max: samples[samples.length - 1]! }
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

const stressInputs = makeInputs(stressState, SAMPLE_BUDGETS)
const ledgerInputs = makeInputs(buildLedgerState(LEDGER_ENTRIES), EMPTY_BUDGETS)
const ledgerClosingInputs = makeInputs(
  stateWithSalaryCycle(buildLedgerState(LEDGER_ENTRIES)),
  ACTIVE_BUDGETS,
)

// Old separate combo on the same stress inputs: each derivation rebuilds
// commitments from events on its own (no prebuilt list), plus the budget
// sweep the sidebar summary also performs. Kept only for context against
// case 1; it is not held to the pending-rows/next-commitment extras, which
// are cheap filters over the single commitments list.
function oldSeparateCombo(inputs: SidebarSummaryInputs) {
  const commitments = buildCommitments(inputs.events, inputs.todayISO)
  const safe = computeSafeToSpend({
    state: inputs.state,
    events: inputs.events,
    goals: inputs.state.goals ?? [],
    cycle: inputs.cycle,
    todayISO: inputs.todayISO,
  })
  const closing = buildClosingSummary(inputs.state, inputs.cycle, inputs.events, inputs.todayISO)
  const budgetOverview = buildBudgetOverview(inputs.state, inputs.budgets, inputs.todayISO)
  return { commitments, safe, closing, budgetOverview }
}

interface Case {
  name: string
  path: string
  run: () => unknown
}

const cases: Case[] = [
  {
    name: 'buildSidebarSummary · stress · budgets>0 (sweep)',
    path: 'budgets sweep; closingsSeen=undefined',
    run: () => buildSidebarSummary(stressInputs),
  },
  {
    name: 'buildSidebarSummary · ledger 10k · budgets=[] (gate)',
    path: 'budgets=[] gate: EMPTY_BUDGET_OVERVIEW, no sweep',
    run: () => buildSidebarSummary(ledgerInputs),
  },
  {
    name: 'buildSidebarSummary · ledger 10k · closing+budgets (sweeps)',
    path: 'closing sweep + budgets sweep on 10k ledger',
    run: () => buildSidebarSummary(ledgerClosingInputs),
  },
  {
    name: 'old separate combo · stress (no prebuilt)',
    path: 'buildCommitments + computeSafeToSpend + buildClosingSummary + buildBudgetOverview',
    run: () => oldSeparateCombo(stressInputs),
  },
]

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

function describe(label: string, inputs: SidebarSummaryInputs): void {
  const summary = buildSidebarSummary(inputs)
  const closing = summary.closing
  console.log(
    `${label}: ${inputs.state.ledger?.length ?? 0} ledger entries, ` +
      `${inputs.events.length} timeline events, ${summary.commitments.length} commitments, ` +
      `nextPayday ${summary.payday.dateISO} (${summary.payday.daysUntil}d), ` +
      `closing ${closing === null ? 'null' : `${closing.periodKey} hasActivity=${closing.hasActivity}`}, ` +
      `closingPending=${summary.closingPending}, ` +
      `budget items ${summary.budgetOverview.items.length} over=${summary.budgetOverview.overCount}, ` +
      `pending rows ${summary.pendingItems.length} [${summary.pendingItems.map((item) => item.kind).join(', ')}]`,
  )
}

console.log('Track D — buildSidebarSummary (single-pass sidebar derivation)')
console.log(
  `today ${TODAY_ISO} · horizon ${HORIZON_DAYS}d (app default: pref 365 -> daysInTwelveMonthHorizon) · ` +
    `warmup ${WARMUPS}, iterations ${ITERATIONS} · events/cycle prebuilt, not timed`,
)
console.log(
  `stress fixture: ${stressState.rules.length} rules, ${stressState.ledger?.length ?? 0} ledger entries`,
)
describe('case 1 path', stressInputs)
describe('case 2 path', ledgerInputs)
describe('case 3 path', ledgerClosingInputs)
console.log(
  'note: closing=null on cases 1-2 (the detected cycle yields no previous paydays, so the closing ledger sweep is skipped) — case 2 times the budgets=[] gate; case 3 forces a salary cycle so the closing sweep runs over the 10k ledger next to 5 budgets',
)
console.log('')

const header = ['case', 'path', 'median ms', 'p95 ms', 'min ms', 'max ms']
const rows: string[][] = []
for (const item of cases) {
  const stats = measure(item.run)
  rows.push([
    item.name,
    item.path,
    stats.median.toFixed(4),
    stats.p95.toFixed(4),
    stats.min.toFixed(4),
    stats.max.toFixed(4),
  ])
}
const widths = header.map((title, column) =>
  Math.max(title.length, ...rows.map((row) => row[column]!.length)),
)
const line = (cells: readonly string[]) =>
  cells.map((cell, index) => cell.padEnd(widths[index]!)).join('  ')
console.log(line(header))
console.log(widths.map((width) => '-'.repeat(width)).join('  '))
for (const row of rows) console.log(line(row))
console.log(`\nsink: ${typeof sink}`)
