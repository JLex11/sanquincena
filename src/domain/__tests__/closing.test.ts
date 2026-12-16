import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { buildClosingSummary } from '../closing'
import { buildCommitments } from '../commitments'
import { resolvePayCycle } from '../payCycle'
import type { FinancialState, LedgerEntry, MovementRule, TimelineEvent } from '../types'

function state(): FinancialState {
  const s = createEmptyFinancialState('2026-04-02')
  s.initialized = true
  s.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: 1_000_000,
      rateEA: 0,
      system: true,
      createdAtISO: '2026-01-01',
    },
  ]
  return s
}

function salary(): MovementRule {
  return {
    id: 'salary',
    title: 'Salario',
    kind: 'income',
    amount: 2_000_000,
    frequency: 'semimonthly',
    startDateISO: '2026-01-01',
    semimonthlyDays: [15, 30],
    pocketId: 'operating',
    category: 'Ingresos',
    active: true,
  }
}

function entry(overrides: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e1',
    kind: 'rule_payment',
    effectiveDateISO: '2026-03-20',
    recordedDateISO: '2026-03-20',
    amount: -100_000,
    pocketDeltas: { operating: -100_000 },
    cashAffected: true,
    title: 'Gasto',
    category: 'Comida',
    ...overrides,
  }
}

function event(overrides: Partial<TimelineEvent>): TimelineEvent {
  return {
    id: 'ev1',
    key: 'ev1',
    dateISO: '2026-03-20',
    scheduledDateISO: '2026-03-20',
    originalDateISO: '2026-03-20',
    source: 'rule',
    kind: 'expense',
    title: 'Pendiente',
    category: 'Servicios',
    amount: -50_000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 0,
    ...overrides,
  }
}

describe('closing', () => {
  test('a correction counts once and its reversal is not income', () => {
    const s = state()
    s.rules = [salary()]
    s.ledger = [
      entry({ id: 'old' }),
      entry({
        id: 'cancel',
        kind: 'rule_payment_reversal',
        reversesId: 'old',
        amount: 100000,
        pocketDeltas: { operating: 100000 },
      }),
      entry({ id: 'new', amount: -18000, pocketDeltas: { operating: -18000 } }),
    ]
    const cycle = resolvePayCycle(s, undefined, '2026-04-02')
    expect(buildClosingSummary(s, cycle, [], '2026-04-02')).toMatchObject({
      income: 0,
      expenses: 18000,
      movementCount: 1,
    })
  })
  test('summarizes the period that ended at the previous payday', () => {
    const s = state()
    s.rules = [salary()]
    s.ledger = [
      entry({
        id: 'in',
        kind: 'rule_payment',
        effectiveDateISO: '2026-03-16',
        amount: 2_000_000,
        category: 'Ingresos',
        pocketDeltas: { operating: 2_000_000 },
      }),
      entry({ id: 'food1', effectiveDateISO: '2026-03-18', amount: -500_000, category: 'Comida' }),
      entry({ id: 'food2', effectiveDateISO: '2026-03-25', amount: -300_000, category: 'Comida' }),
      entry({
        id: 'transport',
        effectiveDateISO: '2026-03-28',
        amount: -200_000,
        category: 'Transporte',
      }),
      entry({ id: 'outside', effectiveDateISO: '2026-03-30', amount: -999_000, category: 'Fuera' }),
      entry({
        id: 'opening',
        kind: 'opening_balance',
        effectiveDateISO: '2026-03-20',
        amount: 500_000,
        category: 'Apertura',
      }),
    ]
    const cycle = resolvePayCycle(s, undefined, '2026-04-02')
    const summary = buildClosingSummary(s, cycle, [], '2026-04-02')
    expect(summary).not.toBeNull()
    expect(summary?.startISO).toBe('2026-03-15')
    expect(summary?.endISO).toBe('2026-03-29')
    expect(summary?.income).toBe(2_000_000)
    expect(summary?.expenses).toBe(1_000_000)
    expect(summary?.net).toBe(1_000_000)
    expect(summary?.topCategories[0]).toEqual({ category: 'Alimentación', amount: 800_000 })
    expect(summary?.notes.some((note) => note.includes('Alimentación'))).toBe(true)
  })

  test('closes the period that ends today when today is payday', () => {
    const s = state()
    s.rules = [salary()]
    const cycle = resolvePayCycle(s, undefined, '2026-03-30')
    const summary = buildClosingSummary(s, cycle, [], '2026-03-30')
    expect(summary?.startISO).toBe('2026-03-15')
    expect(summary?.endISO).toBe('2026-03-29')
    expect(summary?.periodKey).toBe('2026-03-15:2026-03-30')
  })

  test('counts pending commitments inside the period and ignores paid ones', () => {
    const s = state()
    s.rules = [salary()]
    const cycle = resolvePayCycle(s, undefined, '2026-04-02')
    const events = [
      event({ id: 'pending', scheduledDateISO: '2026-03-20', amount: -50_000 }),
      event({ id: 'paid', scheduledDateISO: '2026-03-21', paid: true }),
      event({ id: 'future', scheduledDateISO: '2026-04-20' }),
    ]
    const summary = buildClosingSummary(s, cycle, events, '2026-04-02')
    expect(summary?.pendingCount).toBe(1)
    expect(summary?.pendingAmount).toBe(50_000)
  })

  test('reuses prebuilt commitments for the pending scan', () => {
    const s = state()
    s.rules = [salary()]
    const cycle = resolvePayCycle(s, undefined, '2026-04-02')
    const prebuilt = buildCommitments(
      [event({ id: 'pending', scheduledDateISO: '2026-03-20', amount: -50_000 })],
      '2026-04-02',
    )
    const summary = buildClosingSummary(s, cycle, [], '2026-04-02', prebuilt)
    expect(summary?.pendingCount).toBe(1)
    expect(summary?.pendingAmount).toBe(50_000)
  })

  test('returns null before there are two paydays of history', () => {
    const s = state()
    s.rules = [salary()]
    const cycle = resolvePayCycle(s, undefined, '2026-01-10')
    expect(buildClosingSummary(s, cycle, [], '2026-01-10')).toBeNull()
  })
})
