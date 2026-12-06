import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { detectRecurrencePatterns } from '../../domain/recurrence/detect'
import type { FinancialState, LedgerEntry } from '../../domain/types'
import { createRecurrenceCache, type RecurrenceCacheInputs } from '../RecurrenceStore'

function ledgerEntry(id: string, dateISO: string, amount: number): LedgerEntry {
  return {
    id,
    kind: 'rule_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount,
    operatingDelta: amount,
    remuneratedDelta: 0,
    cashAffected: true,
    title: 'Arriendo',
    category: 'Vivienda',
  }
}

function recurringState(): FinancialState {
  const state = createEmptyFinancialState('2026-03-10')
  state.ledger = [
    ledgerEntry('le-1', '2026-01-05', -1_200_000),
    ledgerEntry('le-2', '2026-02-05', -1_200_000),
    ledgerEntry('le-3', '2026-03-05', -1_200_000),
  ]
  return state
}

function inputs(state: FinancialState, overrides: Partial<RecurrenceCacheInputs> = {}) {
  return {
    state,
    stateRevision: 0,
    todayISO: '2026-03-10',
    decisions: {},
    ...overrides,
  }
}

describe('lazy recurrence cache', () => {
  test('does not detect until the first snapshot is requested', () => {
    const state = recurringState()
    let detections = 0
    const cache = createRecurrenceCache((value, todayISO) => {
      detections += 1
      return detectRecurrencePatterns(value, todayISO)
    })

    cache.setInputs(inputs(state))
    expect(detections).toBe(0)

    const snapshot = cache.getSnapshot()
    expect(detections).toBe(1)
    expect(snapshot.patterns).toEqual(detectRecurrencePatterns(state, '2026-03-10'))
    expect(snapshot.suggestions).toEqual(snapshot.patterns)
  })

  test('reuses detection for repeated reads and unrelated inputs', () => {
    const state = recurringState()
    let detections = 0
    const cache = createRecurrenceCache((value, todayISO) => {
      detections += 1
      return detectRecurrencePatterns(value, todayISO)
    })

    cache.setInputs(inputs(state))
    expect(detections).toBe(0)
    const first = cache.getSnapshot()
    const second = cache.getSnapshot()
    expect(second).toBe(first)
    expect(detections).toBe(1)

    cache.setInputs(
      inputs(state, { decisions: { stale: { kind: 'dismiss', atISO: '2026-03-10' } } }),
    )
    cache.getSnapshot()
    expect(detections).toBe(1)
  })

  test('re-detects only when the revision, the day or the ledger length changes', () => {
    const state = recurringState()
    let detections = 0
    const cache = createRecurrenceCache((value, todayISO) => {
      detections += 1
      return detectRecurrencePatterns(value, todayISO)
    })

    cache.setInputs(inputs(state))
    cache.getSnapshot()
    expect(detections).toBe(1)

    cache.setInputs(inputs(state, { stateRevision: 1 }))
    cache.getSnapshot()
    expect(detections).toBe(2)

    cache.setInputs(inputs(state, { stateRevision: 1, todayISO: '2026-03-11' }))
    cache.getSnapshot()
    expect(detections).toBe(3)

    const extended = {
      ...state,
      ledger: [...state.ledger!, ledgerEntry('le-4', '2026-04-05', -1_200_000)],
    }
    cache.setInputs(inputs(extended, { stateRevision: 1, todayISO: '2026-03-11' }))
    cache.getSnapshot()
    expect(detections).toBe(4)
  })

  test('applies dismissal and snooze decisions without re-running detection', () => {
    const state = recurringState()
    let detections = 0
    const cache = createRecurrenceCache((value, todayISO) => {
      detections += 1
      return detectRecurrencePatterns(value, todayISO)
    })

    cache.setInputs(inputs(state))
    const pattern = cache.getSnapshot().patterns[0]!
    expect(cache.getSnapshot().suggestions).toHaveLength(1)

    cache.setInputs(
      inputs(state, { decisions: { [pattern.key]: { kind: 'dismiss', atISO: '2026-03-10' } } }),
    )
    expect(cache.getSnapshot().suggestions).toHaveLength(0)
    expect(detections).toBe(1)

    cache.setInputs(
      inputs(state, {
        decisions: {
          [pattern.key]: { kind: 'snooze', atISO: '2026-03-10', untilISO: '2026-03-17' },
        },
      }),
    )
    expect(cache.getSnapshot().suggestions).toHaveLength(0)

    cache.setInputs(
      inputs(state, {
        decisions: {
          [pattern.key]: { kind: 'snooze', atISO: '2026-03-10', untilISO: '2026-03-09' },
        },
      }),
    )
    expect(cache.getSnapshot().suggestions).toHaveLength(1)
    expect(detections).toBe(1)
  })

  test('notifies subscribers when decisions change', () => {
    const cache = createRecurrenceCache(detectRecurrencePatterns)
    cache.setInputs(inputs(recurringState()))
    let notifications = 0
    const unsubscribe = cache.subscribe(() => {
      notifications += 1
    })
    cache.notify()
    expect(notifications).toBe(1)
    unsubscribe()
    cache.notify()
    expect(notifications).toBe(1)
  })
})
