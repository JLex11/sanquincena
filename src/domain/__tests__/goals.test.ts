import { describe, expect, test } from 'bun:test'
import { buildGoalProgress } from '../goals'
import { resolvePayCycle } from '../payCycle'
import type { Goal, MovementRule, Pocket } from '../types'

function cycle() {
  const rule: MovementRule = {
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
  return resolvePayCycle(
    {
      schemaVersion: 4,
      initialized: true,
      anchorDateISO: '2026-01-01',
      pockets: [],
      liquidityFloor: 0,
      rules: [rule],
      exceptions: {},
      paidOccurrenceKeys: {},
      transfers: [],
      debts: [],
      receivables: [],
    },
    undefined,
    '2026-03-10',
  )
}

function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'g1',
    title: 'Moto',
    targetAmount: 1_000_000,
    targetDateISO: '2026-03-31',
    pocketId: 'p1',
    createdAtISO: '2026-01-01',
    status: 'active',
    ...overrides,
  }
}

function pockets(): Pocket[] {
  return [{ id: 'p1', name: 'Meta: Moto', balance: 250_000, rateEA: 0, createdAtISO: '2026-01-01' }]
}

describe('goals', () => {
  test('computes progress and the per-payday amount', () => {
    const [progress] = buildGoalProgress([goal()], pockets(), cycle(), '2026-03-10')
    expect(progress?.saved).toBe(250_000)
    expect(progress?.remaining).toBe(750_000)
    expect(progress?.progress).toBe(0.25)
    expect(progress?.paydaysRemaining).toBe(2)
    expect(progress?.requiredPerPayday).toBe(375_000)
    expect(progress?.onTrack).toBe(false)
  })

  test('an overdrawn pocket keeps its real balance but contributes no savings', () => {
    const pocket = { ...pockets()[0]!, balance: -800_000 }
    const [progress] = buildGoalProgress([goal()], [pocket], cycle(), '2026-03-10')
    expect(progress?.pocket?.balance).toBe(-800_000)
    expect(progress?.saved).toBe(0)
    expect(progress?.progress).toBe(0)
    expect(progress?.remaining).toBe(1_800_000)
    expect(progress?.requiredPerPayday).toBe(900_000)
    expect(progress?.onTrack).toBe(false)
  })

  test('is on track when ahead of the linear pace', () => {
    const [progress] = buildGoalProgress(
      [goal()],
      [{ ...pockets()[0]!, balance: 800_000 }],
      cycle(),
      '2026-03-10',
    )
    expect(progress?.onTrack).toBe(true)
  })

  test('fills the pocket from the linked balance and ignores archived goals', () => {
    const [active] = buildGoalProgress(
      [goal(), goal({ id: 'old', status: 'archived' })],
      pockets(),
      cycle(),
      '2026-03-10',
    )
    expect(active?.goal.id).toBe('g1')
    const all = buildGoalProgress([goal({ status: 'archived' })], pockets(), cycle(), '2026-03-10')
    expect(all).toHaveLength(0)
  })

  test('without a deadline there is no required contribution', () => {
    const [progress] = buildGoalProgress(
      [goal({ targetDateISO: undefined })],
      pockets(),
      cycle(),
      '2026-03-10',
    )
    expect(progress?.requiredPerPayday).toBeNull()
    expect(progress?.paydaysRemaining).toBeNull()
  })
})
