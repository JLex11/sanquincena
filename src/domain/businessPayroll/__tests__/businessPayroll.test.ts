import { describe, expect, it } from 'bun:test'
import {
  createEmptyFinancialState,
  exportBackupJson,
  importBackupJson,
  parseStoredFinancialState,
} from '../../backup'
import { resolvePayrollParameters } from '../../payroll/parameters'
import { OPERATING_POCKET_ID } from '../../pockets'
import { projectCashFlow } from '../../projection'
import type { FinancialState } from '../../types'
import { calculateEmployeePeriodPay } from '../calculate'
import { currentPayrollPeriod, payrollPayDatesBetween } from '../periods'
import { calculateEmployerPila, calculateMonthlyProvisions } from '../pila'
import {
  buildPayrollRun,
  canMutatePeriodNovelties,
  formatPaidPaymentReceiptText,
  formatPayrollReceiptText,
  listPastPayrollRuns,
  payEmployeePayrollInState,
  payPendingPayrollBatchInState,
  reverseEmployeePayrollInState,
} from '../run'
import { DEFAULT_BUSINESS_PAYROLL_SETTINGS, type Employee } from '../types'

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-1',
    name: 'Carlos Pérez',
    role: 'Panadero',
    contractKind: 'labor',
    monthlySalary: 1_750_905, // 1 SMMLV 2026
    payFrequency: 'semimonthly',
    payDays: [15, 30],
    startDateISO: '2026-01-01',
    transportAllowanceMode: 'auto',
    arlRiskClass: 1,
    pocketId: OPERATING_POCKET_ID,
    active: true,
    createdAtISO: '2026-01-01',
    updatedAtISO: '2026-01-01',
    ...overrides,
  }
}

function makeState(employees: Employee[], balance = 10_000_000): FinancialState {
  const base = createEmptyFinancialState('2026-12-01')
  return {
    ...base,
    initialized: true,
    pockets: base.pockets.map((p) => (p.id === OPERATING_POCKET_ID ? { ...p, balance } : p)),
    businessPayroll: {
      settings: { ...DEFAULT_BUSINESS_PAYROLL_SETTINGS },
      employees,
      novelties: [],
      payments: [],
    },
  }
}

let seq = 0
const idGen = (prefix: string) => `${prefix}-${++seq}`

describe('businessPayroll domain', () => {
  it('calculates labor employee pay with transport allowance and 4%/4% deductions', () => {
    const { parameters } = resolvePayrollParameters(2026)
    const emp = makeEmployee()
    const breakdown = calculateEmployeePeriodPay(
      emp,
      { periodKey: '2026-12:Q1', periodFraction: 0.5 },
      [],
      parameters,
      DEFAULT_BUSINESS_PAYROLL_SETTINGS,
    )
    expect(breakdown.baseSalary).toBe(Math.round(1_750_905 * 0.5))
    expect(breakdown.transportAllowance).toBe(Math.round(249_095 * 0.5))
    expect(breakdown.healthEmployee).toBe(Math.round(breakdown.baseSalary * 0.04))
    expect(breakdown.pensionEmployee).toBe(Math.round(breakdown.baseSalary * 0.04))
    expect(breakdown.fspEmployee).toBe(0)
    expect(breakdown.netPay).toBe(
      breakdown.baseSalary +
        breakdown.transportAllowance -
        breakdown.healthEmployee -
        breakdown.pensionEmployee,
    )
    expect(breakdown.employerPila.exonerated).toBe(true)
    expect(breakdown.employerPila.health).toBe(0)
    expect(breakdown.employerPila.sena).toBe(0)
    expect(breakdown.employerPila.icbf).toBe(0)
    expect(breakdown.monthlyProvisions.total).toBeGreaterThan(0)
  })

  it('skips transport, deductions, PILA, and provisions for contractors', () => {
    const { parameters } = resolvePayrollParameters(2026)
    const contractor = makeEmployee({
      id: 'emp-c',
      name: 'Laura Gómez',
      contractKind: 'contractor',
      monthlySalary: 2_000_000,
    })
    const breakdown = calculateEmployeePeriodPay(
      contractor,
      { periodKey: '2026-12:Q1', periodFraction: 0.5 },
      [],
      parameters,
      DEFAULT_BUSINESS_PAYROLL_SETTINGS,
    )
    expect(breakdown.transportAllowance).toBe(0)
    expect(breakdown.legalDeductions).toBe(0)
    expect(breakdown.netPay).toBe(1_000_000)
    expect(breakdown.employerPila.total).toBe(0)
    expect(breakdown.monthlyProvisions.total).toBe(0)
  })

  it('applies Art. 114-1 E.T. exoneration rules correctly', () => {
    const { parameters } = resolvePayrollParameters(2026)
    const lowEmp = makeEmployee({ monthlySalary: 2_000_000 })
    const highEmp = makeEmployee({ monthlySalary: parameters.smmlv * 10 })

    const exonerated = calculateEmployerPila(lowEmp, 2_000_000, parameters, {
      ...DEFAULT_BUSINESS_PAYROLL_SETTINGS,
      exoneratedHealthParafiscales: true,
    })
    expect(exonerated.exonerated).toBe(true)
    expect(exonerated.health).toBe(0)

    const notExoneratedSetting = calculateEmployerPila(lowEmp, 2_000_000, parameters, {
      ...DEFAULT_BUSINESS_PAYROLL_SETTINGS,
      exoneratedHealthParafiscales: false,
    })
    expect(notExoneratedSetting.exonerated).toBe(false)
    expect(notExoneratedSetting.health).toBe(Math.round(2_000_000 * 0.085))
    expect(notExoneratedSetting.sena).toBe(Math.round(2_000_000 * 0.02))
    expect(notExoneratedSetting.icbf).toBe(Math.round(2_000_000 * 0.03))

    const aboveThreshold = calculateEmployerPila(highEmp, highEmp.monthlySalary, parameters, {
      ...DEFAULT_BUSINESS_PAYROLL_SETTINGS,
      exoneratedHealthParafiscales: true,
    })
    expect(aboveThreshold.exonerated).toBe(false)
    expect(aboveThreshold.health).toBeGreaterThan(0)
  })

  it('includes novelties (overtime, bonus, advance) and formats receipt text', () => {
    const { parameters } = resolvePayrollParameters(2026)
    const emp = makeEmployee()
    const state = makeState([emp])
    state.businessPayroll!.novelties = [
      {
        id: 'nov-1',
        employeeId: emp.id,
        periodKey: '2026-12:Q1',
        kind: 'bonus',
        amount: 200_000,
        createdAtISO: '2026-12-05',
      },
      {
        id: 'nov-2',
        employeeId: emp.id,
        periodKey: '2026-12:Q1',
        kind: 'advance',
        amount: 100_000,
        createdAtISO: '2026-12-08',
      },
    ]
    const period = currentPayrollPeriod([15, 30], '2026-12-10')
    expect(period.periodKey).toBe('2026-12:Q1')
    const run = buildPayrollRun(state, period, '2026-12-10')
    const line = run.lines[0]!
    expect(line.bonusTotal).toBe(200_000)
    expect(line.advanceTotal).toBe(100_000)
    expect(line.netPay).toBe(
      line.baseSalary + line.transportAllowance + 200_000 - line.legalDeductions - 100_000,
    )
    const receipt = formatPayrollReceiptText(line, period.label, 'Panadería Sol')
    expect(receipt).toContain('Panadería Sol')
    expect(receipt).toContain('Carlos Pérez')
    expect(receipt).toContain('Bonos:')
    expect(receipt).toContain('Adelantos:')
    expect(parameters.smmlv).toBe(1_750_905)
    expect(calculateMonthlyProvisions(emp, line.monthlyTransportAllowance).total).toBeGreaterThan(0)
  })

  it('pays individual and batch, locks novelties when paid, and reverses cleanly', () => {
    const emp1 = makeEmployee({ id: 'emp-1', name: 'Carlos' })
    const emp2 = makeEmployee({
      id: 'emp-2',
      name: 'Ana',
      contractKind: 'contractor',
      monthlySalary: 1_200_000,
    })
    const state = makeState([emp1, emp2], 5_000_000)
    const period = currentPayrollPeriod([15, 30], '2026-12-10')

    // Single payment
    const single = payEmployeePayrollInState(state, {
      employeeId: 'emp-1',
      period,
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    expect(single.ok).toBe(true)
    if (!single.ok) return
    expect(canMutatePeriodNovelties(single.state, 'emp-1', period.periodKey)).toBe(false)
    expect(canMutatePeriodNovelties(single.state, 'emp-2', period.periodKey)).toBe(true)
    const afterSingleBalance = single.state.pockets.find(
      (p) => p.id === OPERATING_POCKET_ID,
    )!.balance
    expect(afterSingleBalance).toBe(5_000_000 - single.payment!.netPaid)
    expect(single.state.ledger?.length).toBe(1)

    // Duplicate blocked
    const dup = payEmployeePayrollInState(single.state, {
      employeeId: 'emp-1',
      period,
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    expect(dup.ok).toBe(false)

    // Batch pays remaining pending only (emp-2)
    const batch = payPendingPayrollBatchInState(single.state, {
      period,
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    expect(batch.ok).toBe(true)
    if (!batch.ok) return
    expect(batch.paidCount).toBe(1)
    expect(batch.state.ledger?.length).toBe(2)
    expect(batch.state.pockets.find((p) => p.id === OPERATING_POCKET_ID)!.balance).toBe(
      afterSingleBalance - 600_000,
    )

    // Reversing emp-1 restores pocket balance, appends reversal ledger entry, and unlocks novelties
    const rev = reverseEmployeePayrollInState(batch.state, single.payment!.id, '2026-12-16', idGen)
    expect(rev.ok).toBe(true)
    if (!rev.ok) return
    expect(canMutatePeriodNovelties(rev.state, 'emp-1', period.periodKey)).toBe(true)
    expect(rev.state.ledger?.length).toBe(3)
    expect(rev.state.ledger![2]!.kind).toBe('rule_payment_reversal')
    expect(rev.state.ledger![2]!.reversesId).toBe(single.payment!.ledgerEntryId)
    expect(rev.state.pockets.find((p) => p.id === OPERATING_POCKET_ID)!.balance).toBe(
      5_000_000 - 600_000,
    )
  })

  it('projects unpaid payroll runs and stops projecting once paid (no double count)', () => {
    const emp = makeEmployee({
      id: 'emp-1',
      name: 'Carlos',
      payFrequency: 'monthly',
      payDays: [15],
    })
    const state = makeState([emp], 5_000_000)

    const before = projectCashFlow(state, { startDateISO: '2026-12-01', horizonDays: 30 })
    const decEvent = before.timelineEvents.find((e) => e.key === 'bpayroll:emp-1:2026-12:M')
    expect(decEvent).toBeDefined()
    expect(decEvent!.amount).toBeLessThan(0)

    const period = payrollPayDatesBetween(emp, '2026-12-01', '2026-12-31')[0]!
    const paid = payEmployeePayrollInState(state, {
      employeeId: emp.id,
      period,
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    expect(paid.ok).toBe(true)
    if (!paid.ok) return

    const after = projectCashFlow(paid.state, { startDateISO: '2026-12-01', horizonDays: 30 })
    const afterEvent = after.timelineEvents.find((e) => e.key === 'bpayroll:emp-1:2026-12:M')
    expect(afterEvent).toBeUndefined()
  })

  it('handles mixed frequencies (weekly + semimonthly + monthly) without double counting in projection', () => {
    const weekly = makeEmployee({
      id: 'emp-w',
      name: 'Semanal',
      contractKind: 'contractor',
      monthlySalary: 3_000_000,
      payFrequency: 'weekly',
      startDateISO: '2026-12-15',
    })
    const monthly = makeEmployee({
      id: 'emp-m',
      name: 'Mensual',
      contractKind: 'contractor',
      monthlySalary: 2_000_000,
      payFrequency: 'monthly',
      payDays: [15],
      startDateISO: '2026-01-01',
    })
    const state = makeState([weekly, monthly], 10_000_000)
    const businessPeriod = currentPayrollPeriod([15, 30], '2026-12-15')
    const run = buildPayrollRun(state, businessPeriod, '2026-12-15')

    const weeklyLine = run.lines.find((l) => l.employee.id === 'emp-w')!
    const monthlyLine = run.lines.find((l) => l.employee.id === 'emp-m')!
    expect(weeklyLine.period.periodKey).toBe('2026-12-15:W')
    expect(weeklyLine.netPay).toBe(Math.round(3_000_000 * (7 / 30)))
    expect(monthlyLine.period.periodKey).toBe('2026-12:M')
    expect(monthlyLine.netPay).toBe(2_000_000)

    const batch = payPendingPayrollBatchInState(state, {
      period: businessPeriod,
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    expect(batch.ok).toBe(true)
    if (!batch.ok) return

    const after = projectCashFlow(batch.state, { startDateISO: '2026-12-15', horizonDays: 30 })
    expect(
      after.timelineEvents.find((e) => e.key === 'bpayroll:emp-w:2026-12-15:W'),
    ).toBeUndefined()
    expect(after.timelineEvents.find((e) => e.key === 'bpayroll:emp-m:2026-12:M')).toBeUndefined()
    // Next weekly run (Dec 22) should still be projected.
    expect(after.timelineEvents.find((e) => e.key === 'bpayroll:emp-w:2026-12-22:W')).toBeDefined()
  })

  it('keeps archived employees visible in corrida if already paid in that period and preserves metadata on backup round-trip', () => {
    const emp = makeEmployee({
      id: 'emp-arch',
      name: 'Archivado',
      payFrequency: 'monthly',
      payDays: [15],
    })
    const state = makeState([emp], 5_000_000)
    const period = currentPayrollPeriod([15, 30], '2026-12-15')
    const paid = payEmployeePayrollInState(state, {
      employeeId: emp.id,
      period: { ...period, periodKey: '2026-12:M', periodFraction: 1 },
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    expect(paid.ok).toBe(true)
    if (!paid.ok) return

    const archivedState: FinancialState = {
      ...paid.state,
      businessPayroll: {
        ...paid.state.businessPayroll!,
        employees: paid.state.businessPayroll!.employees.map((e) => ({ ...e, active: false })),
      },
    }
    const run = buildPayrollRun(archivedState, period, '2026-12-15')
    expect(run.lines.length).toBe(1)
    expect(run.lines[0]!.isPaid).toBe(true)

    const json = exportBackupJson(archivedState)
    const imported = importBackupJson(json)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.state.businessPayroll?.employees.length).toBe(1)
    expect(imported.state.ledger?.[0]?.employeeId).toBe('emp-arch')
    expect(imported.state.ledger?.[0]?.payrollPeriodKey).toBe('2026-12:M')

    // Fast path drops corrupt businessPayroll without throwing or passing invalid object.
    const corrupt = JSON.parse(json) as { state?: Record<string, unknown> } & Record<
      string,
      unknown
    >
    const bare = corrupt.state ?? corrupt
    bare.businessPayroll = 'not-an-object'
    const fast = parseStoredFinancialState(JSON.stringify(bare))
    expect(fast).toBeDefined()
    expect(fast?.businessPayroll).toBeUndefined()
  })

  it('projects PILA in arrears including previous month variable novelties', () => {
    const emp = makeEmployee({ id: 'emp-pila', name: 'María', monthlySalary: 2_000_000 })
    const state = makeState([emp], 10_000_000)
    state.businessPayroll!.settings.includePilaInProjection = true
    state.businessPayroll!.settings.pilaDueDay = 10
    state.businessPayroll!.novelties = [
      {
        id: 'nov-ot',
        employeeId: emp.id,
        periodKey: '2026-12:Q2',
        kind: 'overtime',
        amount: 500_000,
        createdAtISO: '2026-12-20',
      },
    ]

    const projWithOt = projectCashFlow(state, { startDateISO: '2027-01-01', horizonDays: 20 })
    const pilaWithOt = projWithOt.timelineEvents.find((e) => e.key === 'bpila:2026-12')
    expect(pilaWithOt).toBeDefined()
    expect(pilaWithOt!.dateISO).toBe('2027-01-10')

    const stateWithoutOt = makeState([emp], 10_000_000)
    stateWithoutOt.businessPayroll!.settings.includePilaInProjection = true
    stateWithoutOt.businessPayroll!.settings.pilaDueDay = 10
    const projWithoutOt = projectCashFlow(stateWithoutOt, {
      startDateISO: '2027-01-01',
      horizonDays: 20,
    })
    const pilaWithoutOt = projWithoutOt.timelineEvents.find((e) => e.key === 'bpila:2026-12')
    expect(pilaWithoutOt).toBeDefined()
    expect(Math.abs(pilaWithOt!.amount)).toBeGreaterThan(Math.abs(pilaWithoutOt!.amount))
  })

  it('advances currentPayrollPeriod to next month Q1 when [1, 15] is past day 15', () => {
    const next = currentPayrollPeriod([1, 15], '2026-12-20')
    expect(next.periodKey).toBe('2027-01:Q1')
    expect(next.payDateISO).toBe('2027-01-01')
    expect(next.label).toBe('1.ª quincena · ene 2027')
  })

  it('lists past non-reversed payroll runs descending including archived employees and formats historical receipts', () => {
    const emp1 = makeEmployee({ id: 'emp-1', name: 'Carlos Pérez', active: true })
    const emp2 = makeEmployee({ id: 'emp-2', name: 'Ana Ruiz', active: true })
    let state = makeState([emp1, emp2], 10_000_000)

    const p1 = {
      periodKey: '2026-11:Q2',
      label: '2.ª quincena · nov 2026',
      payDateISO: '2026-11-30',
      periodFraction: 0.5,
    }
    const p2 = {
      periodKey: '2026-12:Q1',
      label: '1.ª quincena · dic 2026',
      payDateISO: '2026-12-15',
      periodFraction: 0.5,
    }

    const r1 = payEmployeePayrollInState(state, {
      employeeId: emp1.id,
      period: p1,
      actualDateISO: '2026-11-30',
      idGenerator: idGen,
    })
    if (!r1.ok || !r1.payment) throw new Error('Expected r1 payment')
    state = r1.state

    const r2 = payEmployeePayrollInState(state, {
      employeeId: emp2.id,
      period: p2,
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    if (!r2.ok || !r2.payment) throw new Error('Expected r2 payment')
    state = r2.state

    // Reversed payment should not appear in history
    const r3 = payEmployeePayrollInState(state, {
      employeeId: emp1.id,
      period: p2,
      actualDateISO: '2026-12-15',
      idGenerator: idGen,
    })
    if (!r3.ok || !r3.payment) throw new Error('Expected r3 payment')
    const rev = reverseEmployeePayrollInState(r3.state, r3.payment.id, '2026-12-16', idGen)
    if (!rev.ok) throw new Error('Expected reversal')
    state = {
      ...rev.state,
      businessPayroll: {
        ...rev.state.businessPayroll!,
        employees: rev.state.businessPayroll!.employees.map((e) =>
          e.id === emp1.id ? { ...e, active: false } : e,
        ),
      },
    }

    const runs = listPastPayrollRuns(state)
    expect(runs.map((g) => g.periodKey)).toEqual(['2026-12:Q1', '2026-11:Q2'])
    expect(runs[0]!.payments).toHaveLength(1)
    expect(runs[0]!.payments[0]!.employeeName).toBe('Ana Ruiz')
    expect(runs[1]!.payments[0]!.employeeName).toBe('Carlos Pérez')

    const receipt = formatPaidPaymentReceiptText(
      runs[1]!.payments[0]!.payment,
      'Carlos Pérez',
      'Panadería Sol',
      'Panadero',
    )
    expect(receipt).toContain('Comprobante de pago — Panadería Sol')
    expect(receipt).toContain('Persona: Carlos Pérez (Panadero)')
    expect(receipt).toContain('Periodo: 2.ª quincena · nov 2026')
    expect(receipt).toContain('Total neto pagado:')
  })

  it('keeps weekly and semimonthly employees reachable when frequencies differ from business cycle', () => {
    const weeklyEmp = makeEmployee({
      id: 'emp-w',
      name: 'Luis',
      payFrequency: 'weekly',
      payDays: undefined,
      startDateISO: '2026-05-01',
    })
    const state = makeState([weeklyEmp], 10_000_000)
    const businessSemimonthly = currentPayrollPeriod([15, 30], '2026-05-12')
    const firstRun = buildPayrollRun(state, businessSemimonthly, '2026-05-12')
    expect(firstRun.lines[0]?.period.periodKey).toBe('2026-05-01:W')

    const paidFirst = payEmployeePayrollInState(state, {
      employeeId: weeklyEmp.id,
      period: firstRun.lines[0]!.period,
      actualDateISO: '2026-05-01',
      idGenerator: idGen,
    })
    if (!paidFirst.ok) throw new Error(paidFirst.error)
    const secondRun = buildPayrollRun(paidFirst.state, businessSemimonthly, '2026-05-12')
    expect(secondRun.lines[0]?.period.periodKey).toBe('2026-05-08:W')

    const semiEmp = makeEmployee({
      id: 'emp-q',
      name: 'Sofía',
      payFrequency: 'semimonthly',
      payDays: [15, 30],
      startDateISO: '2026-05-01',
    })
    const monthlyState = makeState([semiEmp], 10_000_000)
    const businessMonthly = currentPayrollPeriod([30], '2026-05-20')
    const monthlyRun = buildPayrollRun(monthlyState, businessMonthly, '2026-05-20')
    expect(monthlyRun.lines[0]?.period.periodKey).toBe('2026-05:Q1')
  })

  it('does not extrapolate weekly overtime into FSP and checks Art. 114-1 against cappedIbc', () => {
    const weeklyHigh = makeEmployee({
      id: 'emp-hi',
      monthlySalary: 5_000_000,
      payFrequency: 'weekly',
      payDays: undefined,
      startDateISO: '2026-12-01',
    })
    const state = makeState([weeklyHigh], 10_000_000)
    state.businessPayroll!.novelties = [
      {
        id: 'nov-ot',
        employeeId: weeklyHigh.id,
        periodKey: '2026-12-01:W',
        kind: 'overtime',
        amount: 600_000,
        createdAtISO: '2026-12-01',
      },
    ]
    const period = {
      periodKey: '2026-12-01:W',
      label: 'Semana · 2026-12-01',
      payDateISO: '2026-12-01',
      periodFraction: 7 / 30,
    }
    const run = buildPayrollRun(state, period, '2026-12-01')
    expect(run.lines[0]?.fspEmployee).toBe(0)

    const nearThreshold = makeEmployee({
      id: 'emp-10',
      monthlySalary: 17_000_000,
      payFrequency: 'monthly',
      payDays: [30],
      startDateISO: '2026-12-01',
    })
    const thresholdState = makeState([nearThreshold], 30_000_000)
    thresholdState.businessPayroll!.novelties = [
      {
        id: 'nov-com',
        employeeId: nearThreshold.id,
        periodKey: '2026-12:M',
        kind: 'commission',
        amount: 1_000_000,
        createdAtISO: '2026-12-01',
      },
    ]
    const thresholdPeriod = currentPayrollPeriod([30], '2026-12-10')
    const thresholdRun = buildPayrollRun(thresholdState, thresholdPeriod, '2026-12-10')
    expect(thresholdRun.lines[0]?.employerPila.exonerated).toBe(false)
  })
})
