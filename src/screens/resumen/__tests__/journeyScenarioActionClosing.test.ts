import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson } from '../../../domain/backup'
import { buildClosingSummary } from '../../../domain/closing'
import { setOccurrencePaid } from '../../../domain/occurrencePayment'
import { resolvePayCycle } from '../../../domain/payCycle'
import { projectCashFlow } from '../../../domain/projection'
import { ruleOccurrenceEventFor } from '../../../domain/ruleOccurrence'
import { buildScenarioInsight } from '../scenarioAnalysis'
import { emptyScenario } from '../scenarios'

const start = '2026-03-15'
const actionDate = '2026-03-20'
const closeDate = '2026-03-30'

function setup() {
  const state = createEmptyFinancialState(start)
  state.pockets.find((p) => p.id === 'operating')!.balance = 1_000_000
  state.liquidityFloor = 500_000
  state.rules = [
    {
      id: 'bill',
      title: 'Factura',
      kind: 'expense',
      amount: 200_000,
      startDateISO: actionDate,
      frequency: 'once',
      active: true,
      category: 'Servicios',
      pocketId: 'operating',
    },
  ]
  return state
}

test('simular informa el riesgo, no registra; solo la acción explícita llega al cierre', () => {
  const state = setup()
  const before = JSON.stringify(state)
  const backupBefore = JSON.parse(exportBackupJson(state)).state
  const patch = { ...emptyScenario(), oneTimeDeltaToday: -400_000, oneTimeDeltaDateISO: actionDate }
  const options = { startDateISO: start, horizonDays: 15 }
  const base = projectCashFlow(state, options)
  const simulation = projectCashFlow(state, { ...options, simulation: patch })
  const insight = buildScenarioInsight({
    state,
    base,
    scenario: simulation,
    patch,
    todayISO: start,
    horizonDays: 15,
  })
  expect(base.projectedEndTotal).toBe(800_000)
  expect(simulation.projectedEndTotal).toBe(400_000)
  expect(insight.verdict).toBe('dip')
  const hypothetical = simulation.timelineEvents.find((event) => event.source === 'scenario')!
  expect(hypothetical).toMatchObject({ dateISO: actionDate, amount: -400_000 })
  expect(JSON.stringify(state)).toBe(before)
  expect(JSON.parse(exportBackupJson(state)).state).toEqual(backupBefore)
  expect(setOccurrencePaid(state, hypothetical.key, true, hypothetical, true, actionDate)).toBe(
    state,
  )
  expect(projectCashFlow(state, options)).toEqual(base)

  const key = `bill:${actionDate}`
  const paid = setOccurrencePaid(
    state,
    key,
    true,
    ruleOccurrenceEventFor(state, key)!,
    true,
    actionDate,
  )
  expect(JSON.stringify(state)).toBe(before)
  expect(paid.paidOccurrenceKeys[key]).toBe(true)
  expect(paid.pockets.find((p) => p.id === 'operating')?.balance).toBe(800_000)
  expect(paid.ledger?.filter((entry) => entry.kind === 'rule_payment')).toHaveLength(1)
  const cycle = resolvePayCycle(paid, [15, 30], closeDate)
  expect(buildClosingSummary(paid, cycle, [], closeDate)).toMatchObject({
    startISO: start,
    endISO: '2026-03-29',
    expenses: 200_000,
    movementCount: 1,
  })
})

test('límite del contrato: cierre con eventos hipotéticos externos los cuenta como pendientes', () => {
  const state = setup()
  const patch = { ...emptyScenario(), oneTimeDeltaToday: -400_000, oneTimeDeltaDateISO: actionDate }
  const result = projectCashFlow(state, { startDateISO: start, horizonDays: 15, simulation: patch })
  const cycle = resolvePayCycle(state, [15, 30], closeDate)
  const hypothetical = result.timelineEvents.filter((event) => event.source === 'scenario')
  expect(hypothetical).toHaveLength(1)
  // This characterizes the domain API, not which projection the UI passes to it.
  expect(buildClosingSummary(state, cycle, hypothetical, closeDate)).toMatchObject({
    expenses: 0,
    movementCount: 0,
    pendingCount: 1,
    pendingAmount: 400_000,
  })
  expect(buildClosingSummary(state, cycle, [], closeDate)).toMatchObject({
    expenses: 0,
    movementCount: 0,
    pendingCount: 0,
    pendingAmount: 0,
  })
})
