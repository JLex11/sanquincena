import { describe, expect, test } from 'bun:test'
import {
  calculateFinalSettlement,
  calculateNetSalary,
  calculatePayroll,
  estimateGrossFromNet,
  payoutsBetween,
} from '../calculate'
import { resolvePayrollParameters } from '../parameters'
import type { PayrollInputs } from '../types'

const params2026 = resolvePayrollParameters(2026).parameters

function inputs(overrides: Partial<PayrollInputs> = {}): PayrollInputs {
  return {
    monthlySalary: 3_000_000,
    variableMonthlyPay: 0,
    employmentStartISO: '2026-01-01',
    asOfISO: '2026-12-07',
    transportAllowanceMode: 'auto',
    vacationTakenDays: 0,
    vacationCarryoverDays: 0,
    ...overrides,
  }
}

describe('calculatePayroll', () => {
  test('calculates a full year with transport allowance for a salary under 2 SMMLV', () => {
    const result = calculatePayroll(inputs())
    expect(result.base.transportAllowance).toBe(249_095)
    expect(result.base.prestacionesBase).toBe(3_249_095)
    expect(result.current.primaJunio.amount).toBe(1_624_548)
    expect(result.current.primaDiciembre.amount).toBe(1_624_548)
    expect(result.current.primaDiciembre.accruedToDate).toBe(1_416_966)
    expect(result.current.cesantias.amount).toBe(3_249_095)
    expect(result.current.cesantias.accruedToDate).toBe(3_041_514)
    expect(result.current.intereses.amount).toBe(389_891)
    expect(result.current.intereses.accruedToDate).toBe(341_663)
    expect(result.current.cesantias.affectsCash).toBe(false)
    expect(result.current.primaJunio.affectsCash).toBe(true)
    expect(result.vacations.accruedDays).toBe(14.04)
    expect(result.vacations.amount).toBe(1_404_167)
  })

  test('excludes transport allowance above 2 SMMLV', () => {
    const result = calculatePayroll(inputs({ monthlySalary: 4_000_000 }))
    expect(result.base.transportAllowance).toBe(0)
    expect(result.current.primaJunio.amount).toBe(2_000_000)
    expect(result.current.cesantias.amount).toBe(4_000_000)
    expect(result.current.intereses.amount).toBe(480_000)
    expect(result.netSalary.net).toBe(3_680_000)
  })

  test('prorates the first period when employment starts mid-year', () => {
    const result = calculatePayroll(
      inputs({ employmentStartISO: '2026-05-01', asOfISO: '2026-12-07' }),
    )
    expect(result.current.primaJunio.daysWorked).toBe(60)
    expect(result.current.primaJunio.amount).toBe(541_516)
    expect(result.current.primaDiciembre.daysWorked).toBe(180)
    expect(result.current.primaDiciembre.amount).toBe(1_624_548)
    expect(result.current.cesantias.amount).toBe(2_166_063)
    expect(result.current.intereses.amount).toBe(173_285)
  })

  test('keeps the semester at 180 days in a leap year', () => {
    const result = calculatePayroll(
      inputs({
        monthlySalary: 3_000_000,
        employmentStartISO: '2028-01-01',
        asOfISO: '2028-12-07',
      }),
    )
    expect(result.current.primaJunio.daysWorked).toBe(180)
    expect(result.current.primaDiciembre.daysWorked).toBe(180)
    expect(result.current.cesantias.daysWorked).toBe(360)
  })

  test('includes variable pay in the base and IBC but not in vacations', () => {
    const result = calculatePayroll(inputs({ variableMonthlyPay: 500_000 }))
    expect(result.base.prestacionesBase).toBe(3_749_095)
    expect(result.base.ibc).toBe(3_500_000)
    expect(result.current.primaJunio.amount).toBe(1_874_548)
    expect(result.vacations.amount).toBe(1_404_167)
    expect(result.netSalary.ibc).toBe(3_500_000)
  })

  test('matches the 2026 minimum salary values', () => {
    const result = calculatePayroll(inputs({ monthlySalary: 1_750_905 }))
    expect(result.base.transportAllowance).toBe(249_095)
    expect(result.base.prestacionesBase).toBe(2_000_000)
    expect(result.current.primaJunio.amount).toBe(1_000_000)
    expect(result.current.cesantias.amount).toBe(2_000_000)
    expect(result.current.intereses.amount).toBe(240_000)
    expect(result.netSalary.net).toBe(1_859_928)
  })

  test('applies the FSP bracket from 4 SMMLV', () => {
    const result = calculatePayroll(inputs({ monthlySalary: 7_003_620 }))
    expect(result.netSalary.cappedIbc).toBe(false)
    expect(result.netSalary.health).toBe(280_145)
    expect(result.netSalary.pension).toBe(280_145)
    expect(result.netSalary.fspRate).toBe(0.01)
    expect(result.netSalary.fsp).toBe(70_036)
    expect(result.netSalary.net).toBe(6_373_294)
  })

  test('warns when upcoming years have no bundled legal values', () => {
    const result = calculatePayroll(
      inputs({ asOfISO: '2027-01-15', employmentStartISO: '2026-01-01' }),
    )
    expect(result.warnings.some((item) => item.code === 'fallback_parameters')).toBe(true)
  })

  test('uses current-year parameters with an override', () => {
    const result = calculatePayroll(
      inputs({
        monthlySalary: 2_000_000,
        parametersOverrides: {
          '2026': { smmlv: 2_000_000, transportAllowance: 300_000, uvt: 60_000 },
        },
      }),
    )
    expect(result.parameters.smmlv).toBe(2_000_000)
    expect(result.base.transportAllowance).toBe(300_000)
  })

  test('lists the next payouts in date order and skips past dates', () => {
    const result = calculatePayroll(inputs())
    expect(result.upcoming.map((payout) => payout.payDateISO)).toEqual([
      '2026-12-20',
      '2027-01-31',
      '2027-02-14',
      '2027-06-30',
      '2027-12-20',
    ])
  })
})

describe('payoutsBetween', () => {
  test('generates a range including next-year cesantías', () => {
    const payouts = payoutsBetween(inputs(), '2027-01-01', '2027-12-31')
    expect(payouts.map((payout) => payout.concept)).toEqual([
      'intereses',
      'cesantias',
      'prima_junio',
      'prima_diciembre',
    ])
  })
})

describe('calculateNetSalary', () => {
  test('deducts health and pension from the IBC without transport', () => {
    const result = calculateNetSalary({
      monthlySalary: 3_000_000,
      variableMonthlyPay: 0,
      transportAllowance: 249_095,
      parameters: params2026,
    })
    expect(result.health).toBe(120_000)
    expect(result.pension).toBe(120_000)
    expect(result.net).toBe(3_009_095)
  })

  test('caps the IBC at 25 SMMLV', () => {
    const result = calculateNetSalary({
      monthlySalary: 60_000_000,
      variableMonthlyPay: 0,
      transportAllowance: 0,
      parameters: params2026,
    })
    expect(result.ibc).toBe(43_772_625)
    expect(result.cappedIbc).toBe(true)
    expect(result.health).toBe(1_750_905)
    expect(result.pension).toBe(1_750_905)
  })
})

describe('estimateGrossFromNet', () => {
  test('recovers the gross salary from a take-home amount with transport', () => {
    const gross = estimateGrossFromNet({
      netAmount: 3_009_095,
      variableMonthlyPay: 0,
      parameters: params2026,
    })
    expect(Math.abs(gross - 3_000_000)).toBeLessThanOrEqual(2)
  })

  test('recovers a gross salary above the transport threshold', () => {
    const gross = estimateGrossFromNet({
      netAmount: 3_680_000,
      variableMonthlyPay: 0,
      parameters: params2026,
    })
    expect(Math.abs(gross - 4_000_000)).toBeLessThanOrEqual(2)
  })

  test('returns zero for a non-positive take-home amount', () => {
    expect(
      estimateGrossFromNet({ netAmount: 0, variableMonthlyPay: 0, parameters: params2026 }),
    ).toBe(0)
  })

  test('honors the transport mode when grossing up', () => {
    const withTransport = estimateGrossFromNet({
      netAmount: 3_000_000,
      variableMonthlyPay: 0,
      parameters: params2026,
      transportAllowanceMode: 'auto',
    })
    const withoutTransport = estimateGrossFromNet({
      netAmount: 3_000_000,
      variableMonthlyPay: 0,
      parameters: params2026,
      transportAllowanceMode: 'none',
    })
    expect(Math.abs(withTransport - 2_990_114)).toBeLessThanOrEqual(2)
    expect(Math.abs(withoutTransport - 3_260_870)).toBeLessThanOrEqual(2)
  })
})

describe('calculateFinalSettlement', () => {
  test('uses the vacation days of the settlement year', () => {
    const result = calculateFinalSettlement({
      ...inputs({ asOfISO: '2027-06-30' }),
      endDateISO: '2027-06-30',
      vacationTakenByYear: { '2026': 5, '2027': 1 },
    })
    expect(result.vacations.takenDays).toBe(1)
    expect(result.vacations.balanceDays).toBe(6.5)
  })

  test('includes only the current semester and year, plus pending salary', () => {
    const result = calculateFinalSettlement({
      ...inputs(),
      endDateISO: '2026-12-07',
      includePendingSalary: true,
      pendingSalaryDays: 5,
    })
    expect(result.prima.amount).toBe(1_416_966)
    expect(result.cesantias.amount).toBe(3_041_514)
    expect(result.intereses.amount).toBe(341_663)
    expect(result.vacations.amount).toBe(1_404_167)
    expect(result.pendingSalary).toBe(500_000)
    expect(result.total).toBe(6_704_310)
  })
})

describe('salary segments (historial de salario)', () => {
  const segments = [
    { fromISO: '2026-01-01', inputAmount: 3_000_000, monthlySalary: 3_000_000 },
    { fromISO: '2026-04-01', inputAmount: 3_600_000, monthlySalary: 3_600_000 },
  ]

  test('prorates the June prima across the salary change on 2026-04-01', () => {
    const result = calculatePayroll(
      inputs({
        monthlySalary: 3_600_000,
        salarySegments: segments,
        transportAllowanceMode: 'none',
        asOfISO: '2026-12-31',
      }),
    )
    expect(result.current.primaJunio.daysWorked).toBe(180)
    expect(result.current.primaJunio.base).toBe(3_300_000)
    expect(result.current.primaJunio.amount).toBe(1_650_000)
  })

  test('prorates cesantías and their interest across the salary change', () => {
    const result = calculatePayroll(
      inputs({
        monthlySalary: 3_600_000,
        salarySegments: segments,
        transportAllowanceMode: 'none',
        asOfISO: '2026-12-31',
      }),
    )
    expect(result.current.cesantias.daysWorked).toBe(360)
    expect(result.current.cesantias.amount).toBe(3_450_000)
    expect(result.current.intereses.amount).toBe(414_000)
  })

  test('does not let a future stretch contaminate the amount accrued to date', () => {
    const result = calculatePayroll(
      inputs({
        monthlySalary: 3_000_000,
        salarySegments: segments,
        transportAllowanceMode: 'none',
        asOfISO: '2026-02-28',
      }),
    )
    expect(result.current.primaJunio.accruedToDate).toBe(500_000)
  })

  test('a single segment equal to monthlySalary reproduces the no-segments result', () => {
    const withSegment = calculatePayroll(
      inputs({
        monthlySalary: 3_000_000,
        salarySegments: [
          { fromISO: '2026-01-01', inputAmount: 3_000_000, monthlySalary: 3_000_000 },
        ],
        transportAllowanceMode: 'none',
        asOfISO: '2026-12-31',
      }),
    )
    const withoutSegments = calculatePayroll(
      inputs({
        monthlySalary: 3_000_000,
        transportAllowanceMode: 'none',
        asOfISO: '2026-12-31',
      }),
    )
    expect(withSegment).toEqual(withoutSegments)
  })

  test('turns off the transport allowance mid-year when the new salary crosses 2 SMMLV', () => {
    const result = calculatePayroll(
      inputs({
        monthlySalary: 4_000_000,
        salarySegments: [
          { fromISO: '2026-01-01', inputAmount: 3_000_000, monthlySalary: 3_000_000 },
          { fromISO: '2026-07-01', inputAmount: 4_000_000, monthlySalary: 4_000_000 },
        ],
        transportAllowanceMode: 'auto',
        asOfISO: '2026-12-31',
      }),
    )
    // First half at 3,000,000 (≤ 2 SMMLV = 3,501,810 in 2026) keeps the
    // 249,095 allowance; the second half at 4,000,000 loses it.
    expect(result.current.primaJunio.base).toBe(3_249_095)
    expect(result.current.primaJunio.amount).toBe(1_624_548)
    expect(result.current.primaDiciembre.base).toBe(4_000_000)
    expect(result.current.primaDiciembre.amount).toBe(2_000_000)
    expect(result.current.cesantias.amount).toBe(3_624_548)
    expect(result.current.intereses.amount).toBe(434_946)
    expect(result.base.transportAllowance).toBe(0)
  })
})

describe('calculateFinalSettlement with salary segments', () => {
  test('prorates prima, cesantías and interest when a change falls inside the period', () => {
    const result = calculateFinalSettlement({
      ...inputs({
        monthlySalary: 3_600_000,
        salarySegments: [
          { fromISO: '2026-01-01', inputAmount: 3_000_000, monthlySalary: 3_000_000 },
          { fromISO: '2026-04-01', inputAmount: 3_600_000, monthlySalary: 3_600_000 },
        ],
        transportAllowanceMode: 'none',
        asOfISO: '2026-06-30',
      }),
      endDateISO: '2026-06-30',
    })
    expect(result.prima.daysWorked).toBe(180)
    expect(result.prima.base).toBe(3_300_000)
    expect(result.prima.amount).toBe(1_650_000)
    expect(result.cesantias.amount).toBe(1_650_000)
    expect(result.intereses.amount).toBe(99_000)
    expect(result.vacations.amount).toBe(900_000)
    expect(result.total).toBe(4_299_000)
  })
})

describe('salary segments: gap and net-year fixes', () => {
  test('extends the first stretch backwards over the gap before its start', () => {
    const result = calculatePayroll(
      inputs({
        monthlySalary: 3_600_000,
        salarySegments: [
          { fromISO: '2026-04-01', inputAmount: 3_000_000, monthlySalary: 3_000_000 },
          { fromISO: '2026-06-01', inputAmount: 3_600_000, monthlySalary: 3_600_000 },
        ],
        transportAllowanceMode: 'none',
        employmentStartISO: '2026-01-01',
        asOfISO: '2026-12-31',
      }),
    )
    // Jan–May at the first recorded salary (150 days), June at the second (30).
    expect(result.current.primaJunio.daysWorked).toBe(180)
    expect(result.current.primaJunio.base).toBe(3_100_000)
    expect(result.current.primaJunio.amount).toBe(1_550_000)
  })

  test('grosses up net stretches with the accrual year parameters, not the stretch start year', () => {
    const netAmount = 2_800_000
    const gross2026 = estimateGrossFromNet({
      netAmount,
      variableMonthlyPay: 0,
      parameters: params2026,
      transportAllowanceMode: 'auto',
    })
    const gross2025 = estimateGrossFromNet({
      netAmount,
      variableMonthlyPay: 0,
      parameters: resolvePayrollParameters(2025).parameters,
      transportAllowanceMode: 'auto',
    })
    expect(gross2026).not.toBe(gross2025)
    const result = calculatePayroll(
      inputs({
        monthlySalary: gross2026,
        salaryInputMode: 'net',
        salarySegments: [
          { fromISO: '2025-04-01', inputAmount: netAmount, monthlySalary: gross2025 },
        ],
        transportAllowanceMode: 'auto',
        employmentStartISO: '2025-04-01',
        asOfISO: '2026-12-31',
      }),
    )
    // Full 2026 at the 2026 gross-up (plus 2026 transport allowance).
    expect(result.current.cesantias.base).toBe(gross2026 + params2026.transportAllowance)
  })
})
