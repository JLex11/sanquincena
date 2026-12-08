import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { addDaysISO, daysBetweenISO } from '../format'
import { projectCashFlow } from '../projection'
import { isRuleOccurrence, ruleOccurrenceDatesBetween } from '../ruleSchedule'
import type { FinancialState, ProjectionOptions } from '../types'

function makeState(): FinancialState {
  const state = createEmptyFinancialState('2026-01-01')
  state.initialized = true
  state.pendingSinceISO = '2025-12-20'
  state.pockets = state.pockets.map((pocket) => {
    if (pocket.id === 'operating') return { ...pocket, balance: 900_000 }
    if (pocket.id === 'remunerated') return { ...pocket, balance: 400_000, rateEA: 0 }
    return pocket
  })
  state.rules = [
    {
      id: 'monthly',
      title: 'Arriendo',
      kind: 'expense',
      amount: 100_000,
      frequency: 'monthly',
      startDateISO: '2025-10-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    },
    {
      id: 'weekly',
      title: 'Mercado',
      kind: 'expense',
      amount: 40_000,
      frequency: 'weekly',
      startDateISO: '2025-12-20',
      pocketId: 'operating',
      category: 'Mercado',
      active: true,
    },
    {
      id: 'once',
      title: 'SOAT',
      kind: 'expense',
      amount: 300_000,
      frequency: 'once',
      startDateISO: '2026-02-10',
      pocketId: 'operating',
      category: 'Transporte',
      active: true,
    },
    {
      id: 'semi',
      title: 'Prima',
      kind: 'income',
      amount: 500_000,
      frequency: 'semiannual',
      startDateISO: '2025-01-01',
      dayOfMonth: 15,
      semiannualMonths: [6, 12],
      pocketId: 'operating',
      category: 'Ingresos',
      active: true,
    },
    {
      id: 'ended',
      title: 'Curso',
      kind: 'expense',
      amount: 80_000,
      frequency: 'monthly',
      startDateISO: '2025-01-01',
      endDateISO: '2026-03-15',
      dayOfMonth: 5,
      pocketId: 'operating',
      category: 'Educación',
      active: true,
    },
    {
      id: 'inactive',
      title: 'Viejo',
      kind: 'expense',
      amount: 60_000,
      frequency: 'monthly',
      startDateISO: '2025-01-01',
      dayOfMonth: 20,
      pocketId: 'operating',
      category: 'Hogar',
      active: false,
    },
  ]

  state.exceptions = {
    'monthly:2026-01-15': {
      key: 'monthly:2026-01-15',
      ruleId: 'monthly',
      originalDateISO: '2026-01-15',
      overrideDateISO: '2026-01-20',
    },
    'monthly:2026-02-15': {
      key: 'monthly:2026-02-15',
      ruleId: 'monthly',
      originalDateISO: '2026-02-15',
      overrideDateISO: '2027-06-15',
    },
    'monthly:2026-03-15': {
      key: 'monthly:2026-03-15',
      ruleId: 'monthly',
      originalDateISO: '2026-03-15',
      skipped: true,
    },
    'weekly:2025-12-27': {
      key: 'weekly:2025-12-27',
      ruleId: 'weekly',
      originalDateISO: '2025-12-27',
      overrideDateISO: '2026-01-03',
      overrideTitle: 'Mercado de la semana',
    },
    'weekly:2026-01-10': {
      key: 'weekly:2026-01-10',
      ruleId: 'weekly',
      originalDateISO: '2026-01-10',
      overrideDateISO: '2026-01-12',
      overrideAmount: 55_000,
    },
    'weekly:2026-01-11': {
      key: 'weekly:2026-01-11',
      ruleId: 'weekly',
      originalDateISO: '2026-01-11',
      overrideDateISO: '2026-01-14',
    },
    'once:2026-02-10': {
      key: 'once:2026-02-10',
      ruleId: 'once',
      originalDateISO: '2026-02-10',
      overrideDateISO: '2026-02-15',
    },
    'semi:2025-12-15': {
      key: 'semi:2025-12-15',
      ruleId: 'semi',
      originalDateISO: '2025-12-15',
      overrideDateISO: '2026-01-05',
    },
    'inactive:2026-01-20': {
      key: 'inactive:2026-01-20',
      ruleId: 'inactive',
      originalDateISO: '2026-01-20',
      overrideDateISO: '2026-01-22',
    },
    'ended:2026-02-05': {
      key: 'ended:2026-02-05',
      ruleId: 'ended',
      originalDateISO: '2026-02-05',
      overrideDateISO: '2026-02-08',
    },
  }

  state.paidOccurrenceKeys = {
    'monthly:2025-12-15': true,
    'monthly:2026-04-15': true,
    'inactive:2025-11-20': true,
    'orphan:2025-12-01': true,
  }
  state.paidOccurrenceSnapshots = {
    'inactive:2025-11-20': {
      title: 'Viejo',
      category: 'Hogar',
      kind: 'expense',
      amount: -60_000,
      pocketId: 'operating',
      scheduledDateISO: '2025-11-20',
      paidAtISO: '2025-11-20',
    },
    'orphan:2025-12-01': {
      title: 'De regla borrada',
      category: 'Hogar',
      kind: 'expense',
      amount: -25_000,
      pocketId: 'operating',
      scheduledDateISO: '2025-12-01',
      paidAtISO: '2025-12-01',
    },
  }
  state.paidOccurrenceAdjustments = {
    'inactive:2025-11-20': { pocketId: 'operating', amount: -60_000 },
  }
  return state
}

/**
 * Deliberately naive reference for the rule-expansion step: scans every
 * exception for every rule, exactly like the implementation before the index.
 * Returns the event keys in projection order so order changes are caught.
 */
function naiveRuleEventKeys(state: FinancialState, options: ProjectionOptions): string[] {
  const startDateISO = options.startDateISO
  const horizon = Math.max(0, Math.trunc(options.horizonDays))
  const endDateISO = addDaysISO(startDateISO, horizon - 1)
  const pendingSince = state.pendingSinceISO ?? state.anchorDateISO
  // biome-ignore lint/complexity/useMathMinMax: ISO dates compare lexicographically; Math.min would coerce to NaN.
  const oldestPendingISO = pendingSince < startDateISO ? pendingSince : startDateISO
  const paidDatesByRule = new Map<string, string[]>()
  for (const [key, paid] of Object.entries(state.paidOccurrenceKeys)) {
    if (!paid || key.length < 12 || key[key.length - 11] !== ':') continue
    const ruleId = key.slice(0, -11)
    const dateISO = key.slice(-10)
    try {
      daysBetweenISO(dateISO, dateISO)
    } catch {
      continue
    }
    const dates = paidDatesByRule.get(ruleId) ?? []
    dates.push(dateISO)
    paidDatesByRule.set(ruleId, dates)
  }

  const usedKeys = new Set<string>()
  const claim = (preferred: string): string => {
    if (!usedKeys.has(preferred)) {
      usedKeys.add(preferred)
      return preferred
    }
    let index = 2
    while (usedKeys.has(`${preferred}#${index}`)) index += 1
    const next = `${preferred}#${index}`
    usedKeys.add(next)
    return next
  }

  const keys: string[] = []
  for (const rule of state.rules) {
    const canProjectRule =
      rule.active &&
      Number.isFinite(rule.amount) &&
      rule.amount > 0 &&
      (!rule.endDateISO || rule.endDateISO >= rule.startDateISO)
    const paidDates = paidDatesByRule.get(rule.id) ?? []
    if (!canProjectRule && paidDates.length === 0) continue

    const candidateDates = canProjectRule
      ? ruleOccurrenceDatesBetween(rule, addDaysISO(oldestPendingISO, -32), endDateISO)
      : []
    const candidates = new Set(candidateDates)
    for (const paidDate of paidDates) candidates.add(paidDate)
    for (const exception of Object.values(state.exceptions)) {
      if (
        canProjectRule &&
        exception.ruleId === rule.id &&
        exception.overrideDateISO !== undefined &&
        exception.overrideDateISO >= startDateISO &&
        exception.overrideDateISO <= endDateISO &&
        isRuleOccurrence(rule, exception.originalDateISO)
      ) {
        candidates.add(exception.originalDateISO)
      }
    }

    for (const originalDateISO of candidates) {
      const origKey = `${rule.id}:${originalDateISO}`
      const exception = state.exceptions[origKey]
      const paid = state.paidOccurrenceKeys[origKey] === true
      const snapshot = paid ? state.paidOccurrenceSnapshots?.[origKey] : undefined
      const scheduledDateISO =
        snapshot?.scheduledDateISO ?? exception?.overrideDateISO ?? originalDateISO
      if (scheduledDateISO < oldestPendingISO && !paid) continue
      // biome-ignore lint/complexity/useMathMinMax: ISO dates compare lexicographically.
      const effectiveDateISO = scheduledDateISO < startDateISO ? startDateISO : scheduledDateISO
      if (effectiveDateISO < startDateISO || effectiveDateISO > endDateISO) continue
      const skipped = Boolean(exception?.skipped)
      if (scheduledDateISO < startDateISO && skipped && !paid) continue
      keys.push(claim(origKey))
    }
  }

  const activeRuleIds = new Set(state.rules.map((rule) => rule.id))
  for (const [key, snapshot] of Object.entries(state.paidOccurrenceSnapshots ?? {})) {
    if (key.length < 12 || key[key.length - 11] !== ':') continue
    if (activeRuleIds.has(key.slice(0, -11))) continue
    if (snapshot.scheduledDateISO > endDateISO) continue
    keys.push(claim(key))
  }
  return keys
}

describe('projectCashFlow exception index', () => {
  const options: ProjectionOptions = { startDateISO: '2026-01-01', horizonDays: 180 }

  test('matches the naive per-rule exception scan event by event and in order', () => {
    const state = makeState()
    const expected = naiveRuleEventKeys(state, options)
    const result = projectCashFlow(state, options)
    const ruleEvents = result.timelineEvents.filter((event) => event.source === 'rule')
    const actual = ruleEvents.map((event) => event.key)
    // Same multiset of events (including "#2" duplicate keys)...
    expect([...actual].sort()).toEqual([...expected].sort())
    // ...and the projection still delivers them in chronological order.
    expect(actual.length).toBeGreaterThan(20)
    for (let index = 1; index < result.timelineEvents.length; index++) {
      expect(
        result.timelineEvents[index - 1]!.dateISO <= result.timelineEvents[index]!.dateISO,
      ).toBe(true)
    }
  })

  test('keeps override titles, amounts and skipped flags when the exception is found through the index', () => {
    const result = projectCashFlow(makeState(), options)
    const weekly = result.timelineEvents.find(
      (event) => event.originalDateISO === '2025-12-27' && event.ruleId === 'weekly',
    )
    expect(weekly?.title).toBe('Mercado de la semana')
    expect(weekly?.scheduledDateISO).toBe('2026-01-03')
    const raised = result.timelineEvents.find(
      (event) => event.originalDateISO === '2026-01-10' && event.ruleId === 'weekly',
    )
    expect(raised?.amount).toBe(-55_000)
    const skipped = result.timelineEvents.find(
      (event) => event.originalDateISO === '2026-03-15' && event.ruleId === 'monthly',
    )
    expect(skipped?.skipped).toBe(true)
    expect(skipped?.amount).toBe(0)
  })

  test('ignores exceptions of inactive rules, out-of-range overrides and non-occurrence dates', () => {
    const result = projectCashFlow(makeState(), options)
    const dates = result.timelineEvents.map((event) => event.originalDateISO)
    expect(dates).not.toContain('2026-01-20')
    expect(dates).not.toContain('2026-01-22')
    expect(dates).not.toContain('2026-01-11')
    expect(dates).not.toContain('2026-02-15')
    expect(dates).toContain('2026-01-15')
    expect(dates).toContain('2026-01-05')
  })

  test('does not mutate the exceptions map or the rules while indexing', () => {
    const state = makeState()
    const snapshot = JSON.stringify(state)
    projectCashFlow(state, options)
    expect(JSON.stringify(state)).toBe(snapshot)
  })
})
