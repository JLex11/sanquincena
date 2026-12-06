import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { FinancialState, LedgerEntry } from '../../types'
import { detectRecurrencePatterns } from '../detect'

const TODAY = '2026-12-05'

function addDaysISO(dateISO: string, days: number): string {
  const [year, month, day] = dateISO.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day! + days))
  return date.toISOString().slice(0, 10)
}

function stateWith(entries: readonly LedgerEntry[]): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.ledger = [...entries]
  return state
}

function entry(
  id: number,
  title: string,
  dateISO: string,
  amount: number,
  category = 'Servicios',
  kind: LedgerEntry['kind'] = 'rule_payment',
): LedgerEntry {
  return {
    id: `le-${id}`,
    kind,
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount,
    operatingDelta: amount,
    remuneratedDelta: 0,
    cashAffected: true,
    title,
    category,
  }
}

function largeLedger(): LedgerEntry[] {
  const entries: LedgerEntry[] = []
  let id = 0
  for (let series = 0; series < 20; series += 1) {
    for (let index = 0; index < 6; index += 1) {
      entries.push(
        entry(
          ++id,
          `Mensual ${series + 1}`,
          addDaysISO('2025-01-05', index * 30 + (series % 3)),
          -100_000 - series * 1_000 - (index % 2) * 300,
        ),
      )
    }
  }
  for (let series = 0; series < 20; series += 1) {
    for (let index = 0; index < 8; index += 1) {
      entries.push(
        entry(
          ++id,
          `Semanal ${series + 1}`,
          addDaysISO('2025-01-06', index * 7 + (series % 2)),
          -20_000 - series * 100 - (index % 2) * 50,
        ),
      )
    }
  }
  while (entries.length < 2000) {
    const index = entries.length
    entries.push(
      entry(
        ++id,
        `Compra ocasional ${index + 1}`,
        addDaysISO('2025-01-02', index % 350),
        -1_000 - (index % 97),
        'Variables',
      ),
    )
  }
  return entries
}

describe('detectRecurrencePatterns — caracterización de 2 000 asientos', () => {
  test('finds exactly the 40 planted series, sorted by confidence', () => {
    const patterns = detectRecurrencePatterns(stateWith(largeLedger()), TODAY)
    expect(patterns).toHaveLength(40)
    expect(patterns.filter((pattern) => pattern.cadence === 'weekly')).toHaveLength(20)
    expect(patterns.filter((pattern) => pattern.cadence === 'monthly')).toHaveLength(20)
    expect(patterns[0]?.key).toBe('expense|operating|1 semanal|servicios|weekly')
    expect(patterns[0]?.confidence).toBe(0.997)

    for (let index = 1; index < patterns.length; index += 1) {
      expect(patterns[index - 1]!.confidence).toBeGreaterThanOrEqual(patterns[index]!.confidence)
    }
    for (const pattern of patterns) {
      const dates = pattern.occurrences.map((occurrence) => occurrence.dateISO)
      expect(dates).toEqual([...dates].sort())
      expect(pattern.occurrences.length).toBeGreaterThanOrEqual(3)
    }
  })

  test('repeated calls over the same ledger are identical', () => {
    const state = stateWith(largeLedger())
    expect(JSON.stringify(detectRecurrencePatterns(state, TODAY))).toBe(
      JSON.stringify(detectRecurrencePatterns(state, TODAY)),
    )
  })

  test('same-day duplicates collapse to the first recorded entry', () => {
    const state = stateWith([
      entry(1, 'Arriendo', '2026-01-05', -1_200_000),
      entry(2, 'Arriendo', '2026-01-05', -1_200_000),
      entry(3, 'Arriendo', '2026-02-05', -1_200_000),
      entry(4, 'Arriendo', '2026-03-05', -1_200_000),
    ])
    const patterns = detectRecurrencePatterns(state, '2026-03-10')
    expect(patterns).toHaveLength(1)
    expect(patterns[0]?.occurrences.map((occurrence) => occurrence.ledgerEntryId)).toEqual([
      'le-1',
      'le-3',
      'le-4',
    ])
  })

  test('malformed and ineligible entries never create a series', () => {
    const state = stateWith([
      entry(1, 'Roto', 'no-es-fecha', -1000),
      entry(2, 'Roto', '2026-13-40', -1000),
      entry(3, 'Roto', '2026-01-01', Number.NaN),
      entry(4, 'Roto', '2026-01-02', -1000, 'Servicios', 'opening_balance'),
      entry(5, '   ', '2026-01-03', -1000),
      entry(6, 'Roto', '2026-01-04', 0),
    ])
    expect(detectRecurrencePatterns(state, TODAY)).toEqual([])
  })

  test('a shuffled ledger produces the same patterns as a sorted one', () => {
    const entries = largeLedger()
    const shuffled = [...entries].reverse()
    expect(JSON.stringify(detectRecurrencePatterns(stateWith(shuffled), TODAY))).toBe(
      JSON.stringify(detectRecurrencePatterns(stateWith(entries), TODAY)),
    )
  })
})
