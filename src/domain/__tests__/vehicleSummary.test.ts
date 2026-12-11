import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import type { LedgerEntry, MovementRule, Vehicle } from '../types'
import {
  activeVehicle,
  archiveVehicleFromState,
  buildVehicleSummary,
  sanitizeVehicles,
  vehicleRules,
} from '../vehicles'

const TODAY = '2026-12-10'

function vehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'veh-1',
    kind: 'moto',
    alias: 'Mi moto',
    plate: 'ABC12D',
    createdAtISO: '2026-01-01',
    ...overrides,
  }
}

function soatRule(): MovementRule {
  return {
    id: 'rule-soat',
    title: 'SOAT',
    kind: 'expense',
    amount: 800_000,
    frequency: 'annual',
    startDateISO: '2026-12-10',
    dayOfMonth: 10,
    pocketId: 'operating',
    category: 'Moto',
    active: true,
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'soat',
  }
}

function tecnoRule(): MovementRule {
  return {
    id: 'rule-tecno',
    title: 'Revisión técnico-mecánica',
    kind: 'expense',
    amount: 220_000,
    frequency: 'annual',
    startDateISO: '2025-01-20',
    dayOfMonth: 20,
    pocketId: 'operating',
    category: 'Moto',
    active: true,
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'tecno',
  }
}

function gasolinaRule(): MovementRule {
  return {
    id: 'rule-gasolina',
    title: 'Gasolina',
    kind: 'expense',
    amount: 200_000,
    frequency: 'monthly_buffer',
    startDateISO: '2026-01-05',
    dayOfMonth: 5,
    pocketId: 'operating',
    category: 'Moto',
    active: true,
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'gasolina',
  }
}

function baseRules(): MovementRule[] {
  return [soatRule(), tecnoRule(), gasolinaRule()]
}

function entry(overrides: Partial<LedgerEntry> & Pick<LedgerEntry, 'id'>): LedgerEntry {
  return {
    kind: 'rule_payment',
    effectiveDateISO: TODAY,
    recordedDateISO: TODAY,
    amount: 0,
    pocketDeltas: {},
    cashAffected: true,
    title: 'Gasto moto',
    category: 'Moto',
    vehicleId: 'veh-1',
    ...overrides,
  }
}

describe('buildVehicleSummary document dues', () => {
  test('puts the unpaid tecno first as overdue and the SOAT due today second', () => {
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules: baseRules(),
      todayISO: TODAY,
    })
    expect(summary.rules.map((item) => item.id)).toEqual([
      'rule-soat',
      'rule-tecno',
      'rule-gasolina',
    ])
    expect(summary.documentDues).toHaveLength(2)

    const [first, second] = summary.documentDues
    expect(first?.expenseKind).toBe('tecno')
    expect(first?.dueDateISO).toBe('2026-01-20')
    expect(first?.occurrenceDateISO).toBe('2026-01-20')
    expect(first?.overdue).toBe(true)
    expect(first?.daysUntil).toBeLessThan(0)

    expect(second?.expenseKind).toBe('soat')
    expect(second?.dueDateISO).toBe('2026-12-10')
    expect(second?.overdue).toBe(false)
    expect(second?.daysUntil).toBe(0)
  })

  test('a paid tecno occurrence moves its due date to the next year', () => {
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules: baseRules(),
      paidOccurrenceKeys: { 'rule-tecno:2026-01-20': true },
      todayISO: TODAY,
    })
    const tecno = summary.documentDues.find((due) => due.expenseKind === 'tecno')
    expect(tecno?.overdue).toBe(false)
    expect(tecno?.dueDateISO).toBe('2027-01-20')
    expect(tecno?.daysUntil).toBeGreaterThan(0)

    const soat = summary.documentDues.find((due) => due.expenseKind === 'soat')
    expect(soat?.dueDateISO).toBe('2026-12-10')
    expect(soat?.overdue).toBe(false)
  })

  test('monthly provision spreads annual documents over twelve months', () => {
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules: baseRules(),
      todayISO: TODAY,
    })
    const expected = Math.round(800_000 / 12 + 220_000 / 12 + 200_000)
    expect(summary.monthlyProvision).toBe(expected)
  })

  test('a partial payment reduces the overdue amount to the remainder', () => {
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules: baseRules(),
      paidOccurrencePartials: {
        'rule-tecno:2026-01-20': [
          {
            id: 'pp-1',
            amount: 120_000,
            pocketId: 'operating',
            dateISO: '2026-01-20',
            cashAffected: true,
          },
        ],
      },
      todayISO: TODAY,
    })
    const tecno = summary.documentDues.find((due) => due.expenseKind === 'tecno')
    expect(tecno?.overdue).toBe(true)
    expect(tecno?.amount).toBe(100_000)
  })

  test('an exception moving the due date into the future clears the overdue state', () => {
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules: baseRules(),
      exceptions: {
        'rule-tecno:2026-01-20': {
          key: 'rule-tecno:2026-01-20',
          ruleId: 'rule-tecno',
          originalDateISO: '2026-01-20',
          overrideDateISO: '2026-12-20',
        },
      },
      todayISO: TODAY,
    })
    const tecno = summary.documentDues.find((due) => due.expenseKind === 'tecno')
    expect(tecno?.overdue).toBe(false)
    expect(tecno?.dueDateISO).toBe('2026-12-20')
    expect(tecno?.daysUntil).toBe(10)
  })

  test('a skipped occurrence stops counting as overdue', () => {
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules: baseRules(),
      exceptions: {
        'rule-tecno:2026-01-20': {
          key: 'rule-tecno:2026-01-20',
          ruleId: 'rule-tecno',
          originalDateISO: '2026-01-20',
          skipped: true,
        },
      },
      todayISO: TODAY,
    })
    const tecno = summary.documentDues.find((due) => due.expenseKind === 'tecno')
    expect(tecno?.overdue).toBe(false)
    expect(tecno?.dueDateISO).toBe('2027-01-20')
  })
})

describe('buildVehicleSummary spending', () => {
  test('nets reversals this month, ignores other vehicles and entries older than twelve months', () => {
    const ledger: LedgerEntry[] = [
      entry({
        id: 'le-gasolina',
        kind: 'rule_payment',
        effectiveDateISO: '2026-12-05',
        recordedDateISO: '2026-12-05',
        amount: -50_000,
        pocketDeltas: { operating: -50_000 },
        vehicleExpenseKind: 'gasolina',
      }),
      entry({
        id: 'le-gasolina-reverso',
        kind: 'rule_payment_reversal',
        effectiveDateISO: '2026-12-06',
        recordedDateISO: '2026-12-06',
        amount: 20_000,
        pocketDeltas: { operating: 20_000 },
        vehicleExpenseKind: 'gasolina',
      }),
      entry({
        id: 'le-otro-vehiculo',
        effectiveDateISO: '2026-12-05',
        recordedDateISO: '2026-12-05',
        amount: -999_000,
        pocketDeltas: { operating: -999_000 },
        vehicleId: 'veh-2',
      }),
      // 400 days before TODAY (2026-12-10): outside the twelve-month window.
      entry({
        id: 'le-viejo',
        effectiveDateISO: '2025-11-05',
        recordedDateISO: '2025-11-05',
        amount: -77_000,
        pocketDeltas: { operating: -77_000 },
      }),
    ]
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules: baseRules(),
      ledger,
      todayISO: TODAY,
    })
    expect(summary.spentThisMonth).toBe(30_000)
    expect(summary.spentLast12Months).toBe(30_000)
  })
})

describe('archiveVehicleFromState', () => {
  test('archives the vehicle and removes its rules but keeps payment history', () => {
    const state = createEmptyFinancialState(TODAY)
    state.vehicles = [vehicle()]
    state.rules = baseRules()
    state.paidOccurrenceKeys = { 'rule-soat:2026-12-10': true }
    state.ledger = [
      entry({
        id: 'le-soat',
        amount: -800_000,
        pocketDeltas: { operating: -800_000 },
        vehicleExpenseKind: 'soat',
      }),
    ]
    const next = archiveVehicleFromState(state, 'veh-1')
    expect(next.vehicles?.[0]?.archived).toBe(true)
    // Rules are removed (not just deactivated: loading forces active=true,
    // which would resurrect paused expenses on the next launch).
    expect(next.rules).toEqual([])
    expect(next.paidOccurrenceKeys).toEqual({ 'rule-soat:2026-12-10': true })
    expect(next.ledger).toHaveLength(1)
    expect(next.ledger?.[0]?.vehicleId).toBe('veh-1')
  })
})

describe('vehicle helpers', () => {
  test('vehicleRules keeps only the rules of the requested vehicle', () => {
    const foreign: MovementRule = { ...gasolinaRule(), id: 'rule-ajena', vehicleId: 'veh-2' }
    const rules = vehicleRules([...baseRules(), foreign], 'veh-1')
    expect(rules.map((item) => item.id)).toEqual(['rule-soat', 'rule-tecno', 'rule-gasolina'])
  })

  test('activeVehicle skips archived vehicles and is undefined without one', () => {
    const archived = vehicle({ id: 'veh-archivada', archived: true })
    const active = vehicle({ id: 'veh-activa' })
    expect(activeVehicle([archived, active])?.id).toBe('veh-activa')
    expect(activeVehicle([active, archived])?.id).toBe('veh-activa')
    expect(activeVehicle([archived])).toBeUndefined()
    expect(activeVehicle([])).toBeUndefined()
    expect(activeVehicle(undefined)).toBeUndefined()
  })

  test('sanitizeVehicles drops invalid entries without losing valid vehicles', () => {
    const cleaned = sanitizeVehicles([
      {
        id: 'veh-1',
        kind: 'moto',
        alias: 'La Poderosa',
        plate: 'abc-12d',
        year: 2023,
        engineCc: 150.4,
        createdAtISO: '2026-01-01',
      },
      { kind: 'moto', alias: 'Sin id' },
      { id: 'veh-1', alias: 'Duplicada' },
      null,
      {
        id: 'veh-2',
        plate: 'ab c-123',
        year: 1970,
        engineCc: 0,
        createdAtISO: '2026-01-02',
      },
    ])
    expect(cleaned.map((item) => item.id)).toEqual(['veh-1', 'veh-2'])

    const [first, second] = cleaned
    expect(first?.alias).toBe('La Poderosa')
    expect(first?.plate).toBe('ABC12D')
    expect(first?.year).toBe(2023)
    expect(first?.engineCc).toBe(150)

    expect(second?.plate).toBe('ABC123')
    expect(second?.alias).toBe('Mi moto')
    expect(second?.year).toBeUndefined()
    expect(second?.engineCc).toBeUndefined()
  })

  test('sanitizeVehicles returns an empty list for non-array input', () => {
    expect(sanitizeVehicles(undefined)).toEqual([])
    expect(sanitizeVehicles('basura')).toEqual([])
    expect(sanitizeVehicles({ id: 'veh-1' })).toEqual([])
  })

  test('sanitizeVehicles keeps a single active vehicle and drops impossible dates', () => {
    const cleaned = sanitizeVehicles([
      { id: 'veh-1', createdAtISO: '2026-01-01', purchaseDateISO: '2026-99-99', engineCc: 99999 },
      { id: 'veh-2', createdAtISO: '2026-01-02' },
      { id: 'veh-3', createdAtISO: '2026-01-03', archived: true },
    ])
    expect(cleaned.map((item) => item.archived === true)).toEqual([false, true, true])
    expect(cleaned[0]?.purchaseDateISO).toBeUndefined()
    expect(cleaned[0]?.engineCc).toBeUndefined()
  })
})

describe('sanitizeVehicles photo and odometer fields', () => {
  test('keeps only the basename of a photo path', () => {
    const cleaned = sanitizeVehicles([
      { id: 'veh-1', createdAtISO: '2026-01-01', photoFileName: '../secretos/foto.png' },
    ])
    expect(cleaned[0]?.photoFileName).toBe('foto.png')
  })

  test('drops a non-string photoFileName', () => {
    const cleaned = sanitizeVehicles([
      { id: 'veh-1', createdAtISO: '2026-01-01', photoFileName: 42 },
    ])
    expect(cleaned[0]?.photoFileName).toBeUndefined()
    expect('photoFileName' in (cleaned[0] ?? {})).toBe(false)
  })

  test('drops a negative currentKm', () => {
    const cleaned = sanitizeVehicles([{ id: 'veh-1', createdAtISO: '2026-01-01', currentKm: -5 }])
    expect(cleaned[0]?.currentKm).toBeUndefined()
    expect('currentKm' in (cleaned[0] ?? {})).toBe(false)
  })

  test('rounds a valid fractional currentKm', () => {
    const cleaned = sanitizeVehicles([
      { id: 'veh-1', createdAtISO: '2026-01-01', currentKm: 12400.6 },
    ])
    expect(cleaned[0]?.currentKm).toBe(12401)
  })

  test('drops a non-numeric currentKm', () => {
    const cleaned = sanitizeVehicles([
      { id: 'veh-1', createdAtISO: '2026-01-01', currentKm: 'mucho' },
    ])
    expect(cleaned[0]?.currentKm).toBeUndefined()
    expect('currentKm' in (cleaned[0] ?? {})).toBe(false)
  })
})
