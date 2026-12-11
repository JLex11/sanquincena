import { describe, expect, test } from 'bun:test'
import type { Vehicle } from '../types'
import {
  getVehicleExpensePreset,
  isVehicleDocumentKind,
  VEHICLE_CATEGORY,
  VEHICLE_EXPENSE_KIND_LABELS,
  VEHICLE_EXPENSE_PRESETS,
  type VehiclePresetId,
  vehicleRuleDraft,
} from '../vehiclePresets'
import { normalizePlate } from '../vehicles'

const vehicle: Vehicle = {
  id: 'veh-1',
  kind: 'moto',
  alias: 'Mi moto',
  plate: 'ABC12D',
  createdAtISO: '2026-01-01',
}

function preset(id: VehiclePresetId) {
  const found = getVehicleExpensePreset(id)
  if (found === undefined) throw new Error(`Missing preset ${id}`)
  return found
}

describe('VEHICLE_EXPENSE_PRESETS', () => {
  test('preset ids are unique', () => {
    const ids = VEHICLE_EXPENSE_PRESETS.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeGreaterThan(0)
  })

  test('document presets are annual and ask for a due date', () => {
    for (const id of ['soat', 'tecno', 'impuesto'] as const) {
      const item = preset(id)
      expect(item.frequency).toBe('annual')
      expect(item.documentDue).toBe(true)
      expect(item.expenseKind).toBe(id)
    }
  })

  test('running-cost presets are monthly buffers with a variable estimate', () => {
    for (const id of ['gasolina', 'mantenimiento'] as const) {
      const item = preset(id)
      expect(item.frequency).toBe('monthly_buffer')
      expect(item.variable).toBe(true)
      expect(item.documentDue).toBe(false)
    }
  })

  test('looks up presets and kind labels', () => {
    expect(getVehicleExpensePreset('soat')?.expenseKind).toBe('soat')
    expect(getVehicleExpensePreset('no-existe')).toBeUndefined()
    expect(getVehicleExpensePreset(undefined)).toBeUndefined()
    expect(VEHICLE_EXPENSE_KIND_LABELS.soat).toBe('SOAT')
    expect(VEHICLE_EXPENSE_KIND_LABELS.gasolina).toBe('Gasolina')
    expect(VEHICLE_CATEGORY).toBe('Moto')
  })
})

describe('vehicleRuleDraft', () => {
  test('builds an ordinary Moto expense rule linked to the vehicle', () => {
    const draft = vehicleRuleDraft({
      preset: preset('soat'),
      vehicle,
      amount: 800_000,
      startDateISO: '2026-03-15',
    })
    expect(draft.category).toBe('Moto')
    expect(draft.category).toBe(VEHICLE_CATEGORY)
    expect(draft.kind).toBe('expense')
    expect(draft.vehicleId).toBe('veh-1')
    expect(draft.vehicleExpenseKind).toBe('soat')
    expect(draft.frequency).toBe('annual')
    expect(draft.dayOfMonth).toBe(15)
    expect(draft.title).toBe(preset('soat').defaultTitle)
    expect(draft.startDateISO).toBe('2026-03-15')
  })

  test('derives the monthly-buffer day from the anchor date', () => {
    const draft = vehicleRuleDraft({
      preset: preset('gasolina'),
      vehicle,
      amount: 200_000,
      startDateISO: '2026-01-05',
    })
    expect(draft.frequency).toBe('monthly_buffer')
    expect(draft.vehicleExpenseKind).toBe('gasolina')
    expect(draft.dayOfMonth).toBe(5)
  })

  test('trims a custom title and falls back to the preset title when blank', () => {
    const custom = vehicleRuleDraft({
      preset: preset('soat'),
      vehicle,
      amount: 800_000,
      startDateISO: '2026-12-10',
      title: '  SOAT de la moto  ',
    })
    expect(custom.title).toBe('SOAT de la moto')

    const blank = vehicleRuleDraft({
      preset: preset('tecno'),
      vehicle,
      amount: 220_000,
      startDateISO: '2026-01-20',
      title: '   ',
    })
    expect(blank.title).toBe(preset('tecno').defaultTitle)
  })

  test('rounds the amount and clamps negatives to zero', () => {
    const rounded = vehicleRuleDraft({
      preset: preset('soat'),
      vehicle,
      amount: 123_456.6,
      startDateISO: '2026-12-10',
    })
    expect(rounded.amount).toBe(123_457)

    const negative = vehicleRuleDraft({
      preset: preset('soat'),
      vehicle,
      amount: -123.7,
      startDateISO: '2026-12-10',
    })
    expect(negative.amount).toBe(0)
  })
})

describe('isVehicleDocumentKind', () => {
  test('recognises only the annual document kinds', () => {
    expect(isVehicleDocumentKind('soat')).toBe(true)
    expect(isVehicleDocumentKind('tecno')).toBe(true)
    expect(isVehicleDocumentKind('impuesto')).toBe(true)
    expect(isVehicleDocumentKind('gasolina')).toBe(false)
    expect(isVehicleDocumentKind('mantenimiento')).toBe(false)
    expect(isVehicleDocumentKind(undefined)).toBe(false)
  })
})

describe('normalizePlate', () => {
  test('strips separators and spaces and uppercases', () => {
    expect(normalizePlate('abc-12d ')).toBe('ABC12D')
    expect(normalizePlate('ab c-123')).toBe('ABC123')
    expect(normalizePlate('')).toBe('')
  })
})
