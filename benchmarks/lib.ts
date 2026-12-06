/**
 * Tiny, dependency-free benchmark harness.
 *
 * Measurements are synchronous: each case is warmed up and then timed with
 * `performance.now()`. The reported figure is the median; p95, min and max are
 * kept so regressions in the tail are visible too.
 *
 * Run the frozen reference suite (measured against the immutable baseline
 * snapshot) with:
 *
 *   bun benchmarks/run-all.ts --reference --out benchmarks/baseline.json
 */
import type { DebtScheduleResult, FinancialState, ProjectionResult } from '../src/domain/types'
import {
  BASELINE_ROOT,
  buildLedgerState,
  chatText1860,
  exceptionsState,
  STRESS_JSON_BYTES,
  sampleState,
  stressJson,
  stressState,
  TODAY_ISO,
  textFixtures,
} from './fixtures'

export interface TimingOptions {
  /** Warm-up runs before sampling. Default 3. */
  warmup?: number
  /** Timed runs. Default 30. */
  iterations?: number
}

export interface TimingStats {
  name: string
  warmup: number
  iterations: number
  medianMs: number
  p95Ms: number
  minMs: number
  maxMs: number
  meanMs: number
  samplesMs: number[]
}

export interface BenchCase {
  name: string
  run: () => unknown
}

export interface SuiteResult {
  suite: string
  source: string
  results: TimingStats[]
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[index]!
}

function median(sorted: readonly number[]): number {
  const size = sorted.length
  if (size === 0) return Number.NaN
  const middle = Math.floor(size / 2)
  if (size % 2 === 1) return sorted[middle]!
  return (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** Times `fn` and returns median/p95/min/max plus the raw samples. */
export function timeIt(name: string, fn: () => unknown, options: TimingOptions = {}): TimingStats {
  const warmup = Math.max(0, Math.trunc(options.warmup ?? 3))
  const iterations = Math.max(1, Math.trunc(options.iterations ?? 30))
  for (let i = 0; i < warmup; i += 1) fn()
  const samples: number[] = []
  for (let i = 0; i < iterations; i += 1) {
    const start = performance.now()
    fn()
    samples.push(performance.now() - start)
  }
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = samples.reduce((total, value) => total + value, 0)
  return {
    name,
    warmup,
    iterations,
    medianMs: round(median(sorted)),
    p95Ms: round(percentile(sorted, 0.95)),
    minMs: round(sorted[0] ?? Number.NaN),
    maxMs: round(sorted[sorted.length - 1] ?? Number.NaN),
    meanMs: round(sum / samples.length),
    samplesMs: samples.map((value) => round(value, 6)),
  }
}

/** Runs every case in order and keeps the case order stable. */
export function runSuite(
  suite: string,
  source: string,
  cases: readonly BenchCase[],
  options: TimingOptions = {},
): SuiteResult {
  const results = cases.map((item) => timeIt(item.name, item.run, options))
  return { suite, source, results }
}

export function formatTable(result: SuiteResult): string {
  const header = ['caso', 'mediana ms', 'p95 ms', 'min ms', 'max ms']
  const rows = result.results.map((item) => [
    item.name,
    item.medianMs.toFixed(4),
    item.p95Ms.toFixed(4),
    item.minMs.toFixed(4),
    item.maxMs.toFixed(4),
  ])
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column]!.length)),
  )
  const line = (cells: readonly string[]) =>
    cells.map((cell, index) => cell.padEnd(widths[index]!)).join('  ')
  const separator = widths.map((width) => '-'.repeat(width)).join('  ')
  return [line(header), separator, ...rows.map((row) => line(row))].join('\n')
}

/** Writes JSON (or any text) creating parent directories when needed. */
export async function writeOutput(path: string, payload: unknown): Promise<void> {
  const target = path.startsWith('/') ? path : `${process.cwd()}/${path}`
  const dir = target.slice(0, target.lastIndexOf('/'))
  if (dir !== '') {
    await import('node:fs/promises').then((fs) => fs.mkdir(dir, { recursive: true }))
  }
  const text = typeof payload === 'string' ? payload : `${JSON.stringify(payload, null, 2)}\n`
  await Bun.write(target, text)
}

/** Imports a module from the immutable baseline snapshot. No fallback: the
 * reference numbers must always come from the snapshot. */
export async function importBaseline<T>(relativePath: string): Promise<T> {
  const specifier = `${BASELINE_ROOT}/${relativePath}`
  try {
    return (await import(specifier)) as T
  } catch (error) {
    throw new Error(
      `Cannot import the baseline snapshot at ${specifier}. Set SANQUINCENA_BASELINE to a checkout of fe2e4c7. ${String(error)}`,
    )
  }
}

interface ProjectionModule {
  projectCashFlow(
    state: FinancialState,
    options: { startDateISO: string; horizonDays: number },
  ): ProjectionResult
}

interface FormatModule {
  formatCOP(amount: number): string
  addDaysISO(dateISO: string, days: number): string
  daysInTwelveMonthHorizon(startDateISO: string): number
}

interface ChatModule {
  parseChatMessage(input: string, options: { todayISO: string }): unknown
  interpretChatMessage(input: string, options: { todayISO: string; state: FinancialState }): unknown
}

interface InboxModule {
  analyzeMessage(
    envelope: {
      id: string
      source: 'notification' | 'paste'
      issuerHint?: string
      title?: string
      body: string
      receivedAtISO: string
    },
    options: { todayISO?: string },
  ): unknown
}

interface ReceiptModule {
  analyzeReceipt(input: {
    text: string
    receivedAtISO: string
    todayISO: string
    source?: 'document_scanner' | 'photo_picker' | 'camera' | 'clipboard'
  }): unknown
}

interface RecurrenceModule {
  detectRecurrencePatterns(state: FinancialState, todayISO: string): unknown[]
}

interface BackupModule {
  importBackupJson(rawJson: string): unknown
}

interface LedgerModule {
  summarizeLedger(state: FinancialState, startISO: string, endISO: string): unknown
}

interface AmortizationModule {
  generateDebtSchedule(
    debt: FinancialState['debts'][number],
    startDateISO: string,
    months: number,
  ): DebtScheduleResult
}

/** Reproduces the §1.1 reference table against the baseline snapshot. */
export async function runReferenceSuite(): Promise<SuiteResult> {
  const projection = await importBaseline<ProjectionModule>('src/domain/projection.ts')
  const format = await importBaseline<FormatModule>('src/domain/format.ts')
  const chat = await importBaseline<ChatModule>('src/domain/chat/interpret.ts')
  const parse = await importBaseline<ChatModule>('src/domain/chat/parse.ts')
  const inbox = await importBaseline<InboxModule>('src/domain/inbox/pipeline.ts')
  const receipt = await importBaseline<ReceiptModule>('src/domain/receipt/pipeline.ts')
  const recurrence = await importBaseline<RecurrenceModule>('src/domain/recurrence/detect.ts')
  const backup = await importBaseline<BackupModule>('src/domain/backup.ts')
  const ledger = await importBaseline<LedgerModule>('src/domain/ledger.ts')
  const amortization = await importBaseline<AmortizationModule>('src/domain/amortization.ts')

  const noExceptions: FinancialState = { ...exceptionsState, exceptions: {} }
  const largeLedger = buildLedgerState(2_000)
  const horizon12m = format.daysInTwelveMonthHorizon(TODAY_ISO)
  const twelveMonth = projection.projectCashFlow(stressState, {
    startDateISO: TODAY_ISO,
    horizonDays: horizon12m,
  })
  const historyStartISO = format.addDaysISO(TODAY_ISO, -364)
  const sms = {
    id: 'benchmark-sms',
    source: 'notification' as const,
    issuerHint: 'Bancolombia',
    title: 'Bancolombia',
    body: textFixtures.bancolombiaSms,
    receivedAtISO: '2026-12-05T12:00:00-05:00',
  }

  const cases: BenchCase[] = [
    {
      name: 'projectCashFlow 90d · muestra',
      run: () =>
        projection.projectCashFlow(sampleState, { startDateISO: TODAY_ISO, horizonDays: 90 }),
    },
    {
      name: 'projectCashFlow 365d · muestra',
      run: () =>
        projection.projectCashFlow(sampleState, { startDateISO: TODAY_ISO, horizonDays: 365 }),
    },
    {
      name: 'projectCashFlow 90d · estrés',
      run: () =>
        projection.projectCashFlow(stressState, { startDateISO: TODAY_ISO, horizonDays: 90 }),
    },
    {
      name: 'projectCashFlow 365d · estrés',
      run: () =>
        projection.projectCashFlow(stressState, { startDateISO: TODAY_ISO, horizonDays: 365 }),
    },
    {
      name: 'projectCashFlow 365d · 80 reglas + 400 excepciones',
      run: () =>
        projection.projectCashFlow(exceptionsState, { startDateISO: TODAY_ISO, horizonDays: 365 }),
    },
    {
      name: 'projectCashFlow 365d · 80 reglas, 0 excepciones',
      run: () =>
        projection.projectCashFlow(noExceptions, { startDateISO: TODAY_ISO, horizonDays: 365 }),
    },
    {
      name: 'interpretChatMessage · consulta',
      run: () =>
        chat.interpretChatMessage('¿cuánto gasté este mes?', {
          todayISO: TODAY_ISO,
          state: sampleState,
        }),
    },
    {
      name: 'interpretChatMessage · registro',
      run: () =>
        chat.interpretChatMessage('gasté 45.000 en mercado ayer', {
          todayISO: TODAY_ISO,
          state: sampleState,
        }),
    },
    {
      name: 'parseChatMessage · texto 1,86 KB',
      run: () => parse.parseChatMessage(chatText1860, { todayISO: TODAY_ISO }),
    },
    {
      name: 'analyzeMessage · SMS Bancolombia',
      run: () => inbox.analyzeMessage(sms, { todayISO: TODAY_ISO }),
    },
    {
      name: 'analyzeReceipt · OCR 300 líneas',
      run: () =>
        receipt.analyzeReceipt({
          text: textFixtures.ocr300Lines,
          receivedAtISO: '2026-12-05T15:30:00.000Z',
          todayISO: TODAY_ISO,
        }),
    },
    {
      name: 'detectRecurrencePatterns · 2 000 asientos',
      run: () => recurrence.detectRecurrencePatterns(largeLedger, TODAY_ISO),
    },
    {
      name: 'importBackupJson · estrés 251 KB',
      run: () => backup.importBackupJson(stressJson),
    },
    {
      name: 'JSON.stringify · estrés 251 KB',
      run: () => JSON.stringify(stressState),
    },
    {
      name: 'formatCOP × 1 000',
      run: () => {
        let total = 0
        for (let i = 0; i < 1_000; i += 1) total += format.formatCOP(i * 1_234.56).length
        return total
      },
    },
    {
      name: 'formateo de eventos 12 m · estrés',
      run: () => {
        let total = 0
        for (const event of twelveMonth.timelineEvents)
          total += format.formatCOP(event.amount).length
        return total
      },
    },
    {
      name: 'generateDebtSchedule × 20 deudas',
      run: () => {
        let rows = 0
        for (const debt of stressState.debts) {
          rows += amortization.generateDebtSchedule(debt, TODAY_ISO, 120).rows.length
        }
        return rows
      },
    },
    {
      name: 'summarizeLedger · 800 asientos, 12 m',
      run: () => ledger.summarizeLedger(stressState, historyStartISO, TODAY_ISO),
    },
  ]

  return runSuite('reference', `baseline:${BASELINE_ROOT}`, cases, { warmup: 5, iterations: 30 })
}

export interface RunMetadata {
  generatedAtISO: string
  bunVersion: string
  platform: string
  arch: string
  fixture: {
    todayISO: string
    stressRules: number
    stressDebts: number
    stressReceivables: number
    stressLedgerEntries: number
    stressPaidOccurrences: number
    stressJsonBytes: number
    stressJsonBytesExpected: number
  }
}

export function buildMetadata(): RunMetadata {
  return {
    generatedAtISO: new Date().toISOString(),
    bunVersion: Bun.version,
    platform: process.platform,
    arch: process.arch,
    fixture: {
      todayISO: TODAY_ISO,
      stressRules: stressState.rules.length,
      stressDebts: stressState.debts.length,
      stressReceivables: stressState.receivables.length,
      stressLedgerEntries: (stressState.ledger ?? []).length,
      stressPaidOccurrences: Object.keys(stressState.paidOccurrenceKeys).length,
      stressJsonBytes: new TextEncoder().encode(JSON.stringify(stressState)).length,
      stressJsonBytesExpected: STRESS_JSON_BYTES,
    },
  }
}
