import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { OPERATING_POCKET_ID } from '../pockets'
import type { FinancialState, LedgerEntry, MovementRule, Vehicle } from '../types'

const TODAY = '2026-12-10'

function validVehicle(): Vehicle {
  return {
    id: 'veh-1',
    kind: 'moto',
    alias: 'Mi moto',
    plate: 'ABC12D',
    year: 2023,
    engineCc: 150,
    createdAtISO: TODAY,
  }
}

function soatRule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'rule-soat',
    title: 'SOAT',
    kind: 'expense',
    amount: 800_000,
    frequency: 'annual',
    startDateISO: '2026-12-10',
    dayOfMonth: 10,
    pocketId: OPERATING_POCKET_ID,
    category: 'Moto',
    active: true,
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'soat',
    ...overrides,
  }
}

function soatLedgerEntry(): LedgerEntry {
  return {
    id: 'le-soat-1',
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-05',
    recordedDateISO: '2026-12-10',
    amount: -800_000,
    pocketDeltas: { [OPERATING_POCKET_ID]: -800_000 },
    cashAffected: true,
    title: 'SOAT',
    category: 'Moto',
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'soat',
  }
}

function stateWithVehicle(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.vehicles = [validVehicle()]
  state.rules = [soatRule()]
  state.ledger = [soatLedgerEntry()]
  return state
}

describe('vehicle backup round-trip', () => {
  test('preserves the vehicle and the vehicle fields of rules and ledger entries', () => {
    const result = importBackupJson(exportBackupJson(stateWithVehicle()))
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.state.vehicles).toHaveLength(1)
    expect(result.state.vehicles?.[0]?.id).toBe('veh-1')
    expect(result.state.vehicles?.[0]?.plate).toBe('ABC12D')
    expect(result.state.vehicles?.[0]?.alias).toBe('Mi moto')
    expect(result.state.vehicles?.[0]?.createdAtISO).toBe(TODAY)

    const rule = result.state.rules.find((item) => item.id === 'rule-soat')
    expect(rule?.frequency).toBe('annual')
    expect(rule?.vehicleId).toBe('veh-1')
    expect(rule?.vehicleExpenseKind).toBe('soat')

    const entry = result.state.ledger?.find((item) => item.id === 'le-soat-1')
    expect(entry?.vehicleId).toBe('veh-1')
    expect(entry?.vehicleExpenseKind).toBe('soat')
    expect(entry?.amount).toBe(-800_000)
  })

  test('drops corrupt vehicle entries and dangling vehicle links without rejecting the document', () => {
    const parsed = JSON.parse(exportBackupJson(stateWithVehicle())) as {
      state: { vehicles: unknown; rules: unknown[] }
    }
    parsed.state.vehicles = [
      {
        id: 'veh-1',
        kind: 'moto',
        alias: 'Mi moto',
        plate: 'ABC12D',
        createdAtISO: TODAY,
      },
      { kind: 'moto', alias: 'Sin id' },
      { id: 'veh-1', alias: 'Duplicada' },
    ]
    parsed.state.rules = [soatRule({ vehicleId: 'veh-fantasma' })]

    const result = importBackupJson(JSON.stringify(parsed))
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.state.vehicles).toHaveLength(1)
    expect(result.state.vehicles?.[0]?.id).toBe('veh-1')
    expect(result.state.vehicles?.[0]?.alias).toBe('Mi moto')

    const rule = result.state.rules.find((item) => item.id === 'rule-soat')
    expect(rule).toBeDefined()
    expect(rule?.vehicleId).toBeUndefined()
    expect(rule?.amount).toBe(800_000)
    expect(rule?.frequency).toBe('annual')
  })

  test('createEmptyFinancialState starts with no vehicles and round-trips the empty list', () => {
    const state = createEmptyFinancialState(TODAY)
    expect(state.vehicles).toEqual([])

    const result = importBackupJson(exportBackupJson(state))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.vehicles).toEqual([])
  })
})

describe('vehicle photo and odometer backup fields', () => {
  test('round-trips photoFileName and currentKm alongside the SOAT rule', () => {
    const state = stateWithVehicle()
    state.vehicles = [{ ...validVehicle(), photoFileName: 'moto-abc.png', currentKm: 18250 }]
    const result = importBackupJson(exportBackupJson(state))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.vehicles).toHaveLength(1)
    expect(result.state.vehicles?.[0]?.photoFileName).toBe('moto-abc.png')
    expect(result.state.vehicles?.[0]?.currentKm).toBe(18250)
    const rule = result.state.rules.find((item) => item.id === 'rule-soat')
    expect(rule?.vehicleId).toBe('veh-1')
    expect(rule?.vehicleExpenseKind).toBe('soat')
  })

  test('tolerates corrupt photoFileName and currentKm without rejecting the document', () => {
    const parsed = JSON.parse(exportBackupJson(stateWithVehicle())) as {
      state: { vehicles: Array<Record<string, unknown>> }
    }
    const original = parsed.state.vehicles[0] ?? {}
    parsed.state.vehicles = [{ ...original, photoFileName: 123, currentKm: -9 }]
    const result = importBackupJson(JSON.stringify(parsed))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.vehicles).toHaveLength(1)
    const vehicle = result.state.vehicles?.[0]
    expect(vehicle?.id).toBe('veh-1')
    expect(vehicle?.alias).toBe('Mi moto')
    expect(vehicle?.plate).toBe('ABC12D')
    expect(vehicle?.photoFileName).toBeUndefined()
    expect(vehicle?.currentKm).toBeUndefined()
    expect('photoFileName' in (vehicle ?? {})).toBe(false)
    expect('currentKm' in (vehicle ?? {})).toBe(false)
    const rule = result.state.rules.find((item) => item.id === 'rule-soat')
    expect(rule?.vehicleId).toBe('veh-1')
    expect(rule?.vehicleExpenseKind).toBe('soat')
    expect(rule?.amount).toBe(800_000)
    const entry = result.state.ledger?.find((item) => item.id === 'le-soat-1')
    expect(entry?.amount).toBe(-800_000)
  })
})
