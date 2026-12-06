/**
 * Ledger growth analysis: document size and the costs that scale with the
 * append-only ledger. Projection is included to show that it does not read the
 * ledger and therefore stays flat.
 *
 * Run: bun benchmarks/ledger-scaling.ts
 */
import {
  createSampleFinancialState,
  importBackupJson,
  parseStoredFinancialState,
} from '../src/domain/backup'
import { addDaysISO } from '../src/domain/format'
import { projectCashFlow } from '../src/domain/projection'
import { detectRecurrencePatterns } from '../src/domain/recurrence/detect'
import type { FinancialState } from '../src/domain/types'
import { createMemoryStore } from '../src/storage/kv'
import { saveFinancialState } from '../src/storage/repository'

const TODAY = '2026-12-05'
const SIZES = [500, 1_000, 2_000, 5_000, 10_000] as const

function makeState(entries: number): FinancialState {
  const state = createSampleFinancialState(TODAY)
  state.ledger = []
  for (let index = 0; index < entries; index += 1) {
    const dateISO = addDaysISO(TODAY, -entries + index)
    state.ledger.push({
      id: `ledger-${index}`,
      kind: 'rule_payment',
      effectiveDateISO: dateISO,
      recordedDateISO: dateISO,
      amount: -50_000,
      operatingDelta: -50_000,
      remuneratedDelta: 0,
      cashAffected: true,
      title: index % 3 === 0 ? 'Uber' : index % 3 === 1 ? 'Mercado' : 'Cafe',
      category: index % 2 === 0 ? 'Transporte' : 'Comida',
    })
  }
  return state
}

function median(fn: () => unknown, iterations = 8): number {
  for (let index = 0; index < 3; index += 1) fn()
  const samples: number[] = []
  for (let index = 0; index < iterations; index += 1) {
    const start = performance.now()
    fn()
    samples.push(performance.now() - start)
  }
  samples.sort((left, right) => left - right)
  return samples[Math.floor(samples.length / 2)]!
}

function format(value: number): string {
  return value.toFixed(2).padStart(8)
}

console.log('ledger |   JSON KB | parseFast | strictImport |     save |   detect | project365')
console.log('-------|-----------|-----------|--------------|----------|----------|-----------')
for (const entries of SIZES) {
  const state = makeState(entries)
  const raw = JSON.stringify(state)
  const store = createMemoryStore()
  console.log(
    [
      String(entries).padStart(6),
      (Buffer.byteLength(raw) / 1024).toFixed(1).padStart(9),
      format(median(() => parseStoredFinancialState(raw))),
      format(median(() => importBackupJson(raw))),
      format(median(() => saveFinancialState(store, state))),
      format(median(() => detectRecurrencePatterns(state, TODAY), 5)),
      format(median(() => projectCashFlow(state, { startDateISO: TODAY, horizonDays: 365 }), 5)),
    ].join(' | '),
  )
}
