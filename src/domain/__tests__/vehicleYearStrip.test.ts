import { describe, expect, test } from 'bun:test'
import type { MovementRule, Vehicle } from '../types'
import { buildVehicleSummary, type VehicleSummaryInput, type VehicleYearMonth } from '../vehicles'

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

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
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
    ...overrides,
  }
}

type SummaryExtras = Omit<VehicleSummaryInput, 'vehicle' | 'rules' | 'todayISO'>

function summary(rules: MovementRule[], extras: SummaryExtras = {}) {
  return buildVehicleSummary({ vehicle: vehicle(), rules, todayISO: TODAY, ...extras })
}

function bucket(strip: VehicleYearMonth[], monthISO: string): VehicleYearMonth {
  const found = strip.find((item) => item.monthISO === monthISO)
  if (found === undefined) throw new Error(`Missing bucket ${monthISO}`)
  return found
}

describe('vehicle year strip structure', () => {
  test('builds twelve empty buckets from December 2026 through November 2027 without document rules', () => {
    const result = summary([])
    expect(result.yearStrip).toHaveLength(12)
    expect(result.yearStrip[0]?.monthISO).toBe('2026-12')
    expect(result.yearStrip[0]?.label).toBe('Dic')
    expect(result.yearStrip[11]?.monthISO).toBe('2027-11')
    expect(result.yearStrip[11]?.label).toBe('Nov')
    expect(result.yearStrip.map((item) => item.monthISO)).toEqual([
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
      '2027-06',
      '2027-07',
      '2027-08',
      '2027-09',
      '2027-10',
      '2027-11',
    ])
    for (const month of result.yearStrip) {
      expect(month.total).toBe(0)
      expect(month.hits).toEqual([])
    }
  })
})

describe('vehicle year strip document hits', () => {
  test('places an annual SOAT due today in December 2026 and not in December 2027', () => {
    const result = summary([rule()])
    const december = bucket(result.yearStrip, '2026-12')
    expect(december.label).toBe('Dic')
    expect(december.total).toBe(800_000)
    expect(december.hits).toEqual([
      {
        ruleId: 'rule-soat',
        occurrenceDateISO: '2026-12-10',
        expenseKind: 'soat',
        label: 'SOAT',
        amount: 800_000,
        dateISO: '2026-12-10',
        day: 10,
      },
    ])
    const november27 = bucket(result.yearStrip, '2027-11')
    expect(november27.total).toBe(0)
    expect(november27.hits).toEqual([])
    expect(result.yearStrip.some((month) => month.monthISO === '2027-12')).toBe(false)
    expect(
      result.yearStrip.flatMap((month) => month.hits).some((hit) => hit.dateISO === '2027-12-10'),
    ).toBe(false)
  })

  test('places a vehicle tax due in March 2027 in that bucket only', () => {
    const result = summary([
      rule({
        id: 'rule-impuesto',
        title: 'Impuesto vehicular',
        amount: 300_000,
        startDateISO: '2027-03-15',
        dayOfMonth: 15,
        vehicleExpenseKind: 'impuesto',
      }),
    ])
    const march = bucket(result.yearStrip, '2027-03')
    expect(march.total).toBe(300_000)
    expect(march.hits).toEqual([
      {
        ruleId: 'rule-impuesto',
        occurrenceDateISO: '2027-03-15',
        expenseKind: 'impuesto',
        label: 'Impuesto vehicular',
        amount: 300_000,
        dateISO: '2027-03-15',
        day: 15,
      },
    ])
    expect(result.yearStrip.flatMap((month) => month.hits)).toHaveLength(1)
  })

  test('includes voluntary insurance as a document in the strip', () => {
    const result = summary([
      rule({
        id: 'rule-seguro',
        title: 'Seguro todo riesgo',
        amount: 500_000,
        startDateISO: '2027-06-15',
        dayOfMonth: 15,
        vehicleExpenseKind: 'seguro',
      }),
    ])
    const june = bucket(result.yearStrip, '2027-06')
    expect(june.total).toBe(500_000)
    expect(june.hits).toEqual([
      {
        ruleId: 'rule-seguro',
        occurrenceDateISO: '2027-06-15',
        expenseKind: 'seguro',
        label: 'Seguro',
        amount: 500_000,
        dateISO: '2027-06-15',
        day: 15,
      },
    ])
  })

  test('excludes running fuel costs from the strip', () => {
    const result = summary([
      rule({
        id: 'rule-gasolina',
        title: 'Gasolina',
        amount: 200_000,
        frequency: 'monthly_buffer',
        startDateISO: '2026-01-05',
        dayOfMonth: 5,
        vehicleExpenseKind: 'gasolina',
      }),
    ])
    expect(result.yearStrip.flatMap((month) => month.hits)).toEqual([])
    for (const month of result.yearStrip) {
      expect(month.total).toBe(0)
    }
  })

  test('excludes a paid SOAT occurrence from its bucket', () => {
    const result = summary([rule()], {
      paidOccurrenceKeys: { 'rule-soat:2026-12-10': true },
    })
    const december = bucket(result.yearStrip, '2026-12')
    expect(december.total).toBe(0)
    expect(december.hits).toEqual([])
    expect(result.yearStrip.flatMap((month) => month.hits)).toEqual([])
  })

  test('moves a SOAT occurrence to the override month', () => {
    const result = summary([rule()], {
      exceptions: {
        'rule-soat:2026-12-10': {
          key: 'rule-soat:2026-12-10',
          ruleId: 'rule-soat',
          originalDateISO: '2026-12-10',
          overrideDateISO: '2027-01-05',
        },
      },
    })
    const december = bucket(result.yearStrip, '2026-12')
    expect(december.total).toBe(0)
    expect(december.hits).toEqual([])
    const january = bucket(result.yearStrip, '2027-01')
    expect(january.total).toBe(800_000)
    expect(january.hits).toEqual([
      {
        ruleId: 'rule-soat',
        occurrenceDateISO: '2026-12-10',
        expenseKind: 'soat',
        label: 'SOAT',
        amount: 800_000,
        dateISO: '2027-01-05',
        day: 5,
      },
    ])
  })

  test('omits a skipped SOAT occurrence from December 2026', () => {
    const result = summary([rule()], {
      exceptions: {
        'rule-soat:2026-12-10': {
          key: 'rule-soat:2026-12-10',
          ruleId: 'rule-soat',
          originalDateISO: '2026-12-10',
          skipped: true,
        },
      },
    })
    const december = bucket(result.yearStrip, '2026-12')
    expect(december.total).toBe(0)
    expect(december.hits).toEqual([])
    expect(result.yearStrip.flatMap((month) => month.hits)).toEqual([])
  })

  test('shows only the remainder after a partial payment', () => {
    const result = summary([rule()], {
      paidOccurrencePartials: {
        'rule-soat:2026-12-10': [
          {
            id: 'pp-1',
            amount: 300_000,
            pocketId: 'operating',
            dateISO: '2026-12-10',
            cashAffected: true,
          },
        ],
      },
    })
    const december = bucket(result.yearStrip, '2026-12')
    expect(december.total).toBe(500_000)
    expect(december.hits).toHaveLength(1)
    expect(december.hits[0]?.amount).toBe(500_000)
    expect(december.hits[0]?.dateISO).toBe('2026-12-10')
  })

  test('sums two documents due in the same month ordered by date', () => {
    const result = summary([
      rule({
        id: 'rule-impuesto',
        title: 'Impuesto vehicular',
        amount: 300_000,
        startDateISO: '2026-12-20',
        dayOfMonth: 20,
        vehicleExpenseKind: 'impuesto',
      }),
      rule(),
    ])
    const december = bucket(result.yearStrip, '2026-12')
    expect(december.total).toBe(1_100_000)
    expect(december.hits.map((hit) => hit.dateISO)).toEqual(['2026-12-10', '2026-12-20'])
    expect(december.hits.map((hit) => hit.expenseKind)).toEqual(['soat', 'impuesto'])
    expect(december.hits.map((hit) => hit.day)).toEqual([10, 20])
    expect(december.hits.map((hit) => hit.amount)).toEqual([800_000, 300_000])
  })

  test('an occurrence already past but moved by exception lands in its future month', () => {
    const result = summary([rule({ amount: 800_000, startDateISO: '2025-12-05', dayOfMonth: 5 })], {
      exceptions: {
        'rule-soat:2026-12-05': {
          key: 'rule-soat:2026-12-05',
          ruleId: 'rule-soat',
          originalDateISO: '2026-12-05',
          overrideDateISO: '2027-02-10',
        },
      },
    })
    const february = bucket(result.yearStrip, '2027-02')
    expect(february.total).toBe(800_000)
    expect(february.hits[0]?.dateISO).toBe('2027-02-10')
    expect(february.hits[0]?.day).toBe(10)
    expect(bucket(result.yearStrip, '2026-12').total).toBe(0)
  })
})
