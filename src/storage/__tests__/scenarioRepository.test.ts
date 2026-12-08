import { describe, expect, test } from 'bun:test'
import { createMemoryStore } from '../kv'
import {
  clearScenarioLibrary,
  loadScenarioLibrary,
  MAX_SAVED_SCENARIOS,
  SCENARIOS_KEY,
  saveScenarioLibrary,
} from '../scenarioRepository'

function patch(overrides = {}) {
  return {
    enabled: true,
    extraMonthlyIncome: 100_000,
    extraMonthlyExpense: 0,
    oneTimeDeltaToday: 0,
    extraDebtMonthlyPayment: 0,
    ...overrides,
  }
}

describe('scenarioRepository', () => {
  test('starts empty when there is no stored library', () => {
    expect(loadScenarioLibrary(createMemoryStore())).toEqual({
      version: 1,
      active: null,
      saved: [],
    })
  })

  test('round-trips the active scenario and saved scenarios', () => {
    const store = createMemoryStore()
    saveScenarioLibrary(store, {
      version: 1,
      active: patch({ oneTimeDeltaToday: -500_000, oneTimeDeltaDateISO: '2027-01-20' }),
      activeName: 'QA Compra',
      saved: [
        {
          id: 'saved-1',
          name: 'Moto',
          patch: patch({
            newDebt: {
              name: 'Moto',
              principal: 2_000_000,
              annualRateEA: 0.24,
              termMonths: 12,
              startDateISO: '2026-12-07',
            },
          }),
          createdAtISO: '2026-12-07',
          updatedAtISO: '2026-12-07',
        },
      ],
    })

    const loaded = loadScenarioLibrary(store)
    expect(loaded.active?.oneTimeDeltaToday).toBe(-500_000)
    expect(loaded.active?.oneTimeDeltaDateISO).toBe('2027-01-20')
    expect(loaded.activeName).toBe('QA Compra')
    expect(loaded.saved).toHaveLength(1)
    expect(loaded.saved[0]?.patch.newDebt?.principal).toBe(2_000_000)
  })

  test('ignores corrupt documents instead of crashing', () => {
    const store = createMemoryStore({ [SCENARIOS_KEY]: '{not json' })
    expect(loadScenarioLibrary(store)).toEqual({ version: 1, active: null, saved: [] })
  })

  test('normalizes invalid nested values and keeps dates only when valid', () => {
    const store = createMemoryStore({
      [SCENARIOS_KEY]: JSON.stringify({
        active: {
          extraMonthlyIncome: 'not a number',
          oneTimeDeltaToday: 250_000,
          oneTimeDeltaDateISO: 'not-a-date',
          newDebt: { principal: -10, termMonths: 0, startDateISO: '2026-13-40' },
          ruleAdjustments: { rent: { active: false, amount: 'bad' } },
        },
        saved: [],
      }),
    })
    const loaded = loadScenarioLibrary(store)
    expect(loaded.active).toMatchObject({
      enabled: true,
      extraMonthlyIncome: 0,
      oneTimeDeltaToday: 250_000,
    })
    expect(loaded.active?.oneTimeDeltaDateISO).toBeUndefined()
    expect(loaded.active?.newDebt).toBeUndefined()
    expect(loaded.active?.ruleAdjustments).toEqual({ rent: { active: false } })
  })

  test('caps the number of saved scenarios', () => {
    const store = createMemoryStore()
    const saved = Array.from({ length: MAX_SAVED_SCENARIOS + 2 }, (_, index) => ({
      id: `saved-${index}`,
      name: `Escenario ${index}`,
      patch: patch(),
      createdAtISO: '2026-12-07',
      updatedAtISO: '2026-12-07',
    }))
    saveScenarioLibrary(store, { version: 1, active: null, saved })
    expect(loadScenarioLibrary(store).saved).toHaveLength(MAX_SAVED_SCENARIOS)
  })

  test('clears the library', () => {
    const store = createMemoryStore()
    saveScenarioLibrary(store, { version: 1, active: patch(), saved: [] })
    expect(store.getString(SCENARIOS_KEY)).toBeDefined()
    clearScenarioLibrary(store)
    expect(store.getString(SCENARIOS_KEY)).toBeUndefined()
  })
})
