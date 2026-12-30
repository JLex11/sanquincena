import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { currentPayrollPeriod } from '../../../businessPayroll/periods'
import { buildPayrollRun, payEmployeePayrollInState } from '../../../businessPayroll/run'
import { appendLedgerEntry } from '../../../ledger'
import { resolvePayCycle } from '../../../payCycle'
import { projectCashFlow } from '../../../projection'
import { buildToolAnswer, parseToolQuery } from '../toolQuery'

const TODAY = '2026-12-30'

function makeBusinessState() {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.pockets[0]!.balance = 5_000_000
  state.businessPayroll = {
    settings: {
      exoneratedHealthParafiscales: true,
      includePilaInProjection: false,
      pilaDueDay: 10,
    },
    employees: [
      {
        id: 'emp-1',
        name: 'Carlos Pérez',
        role: 'Panadero',
        contractKind: 'labor',
        monthlySalary: 1_750_905,
        payFrequency: 'semimonthly',
        payDays: [15, 30],
        startDateISO: '2026-12-01',
        transportAllowanceMode: 'auto',
        arlRiskClass: 1,
        pocketId: 'operating',
        active: true,
        createdAtISO: '2026-12-01',
        updatedAtISO: '2026-12-01',
      },
    ],
    novelties: [],
    payments: [],
  }
  return state
}

describe('business assistant queries', () => {
  test('classifies business summary and payroll questions only in business profile', () => {
    expect(
      parseToolQuery('como va el mes del negocio', '¿Cómo va el mes del negocio?', {
        activeProfile: 'business',
      })?.topic,
    ).toBe('business_summary')
    expect(
      parseToolQuery('cual es el resultado del mes', '¿Cuál es el resultado del mes?', {
        activeProfile: 'business',
      })?.topic,
    ).toBe('business_summary')
    expect(
      parseToolQuery('cuanto cuesta mi nomina', '¿Cuánto cuesta mi nómina?', {
        activeProfile: 'business',
      })?.topic,
    ).toBe('business_payroll')
    expect(
      parseToolQuery('cuanto pago de pila', '¿Cuánto pago de PILA?', {
        activeProfile: 'business',
      })?.topic,
    ).toBe('business_payroll')
    // Personal profile (and default) must NOT be hijacked by business topics.
    expect(
      parseToolQuery('cual es el resultado del mes', '¿Cuál es el resultado del mes?')?.topic,
    ).toBeUndefined()
    expect(
      parseToolQuery('cual es el resultado del mes', '¿Cuál es el resultado del mes?', {
        activeProfile: 'personal',
      })?.topic,
    ).toBeUndefined()
    expect(
      parseToolQuery('cuanto pago de pila', '¿Cuánto pago de PILA?', {
        activeProfile: 'personal',
      })?.topic,
    ).toBeUndefined()
    expect(
      parseToolQuery('cuanto cuesta mi nomina', '¿Cuánto cuesta mi nómina?', {
        activeProfile: 'personal',
      })?.topic,
    ).toBeUndefined()
    expect(
      parseToolQuery(
        'cuanto valen 3 horas extra nocturnas',
        '¿Cuánto valen 3 horas extra nocturnas?',
        { activeProfile: 'business' },
      )?.topic,
    ).toBe('overtime')
    expect(
      parseToolQuery('como cerre la quincena', '¿Cómo cerré la quincena?', {
        activeProfile: 'business',
      })?.topic,
    ).toBe('closing')
  })

  test('returns empty clarify for business_summary without movements', () => {
    const state = makeBusinessState()
    const cycle = resolvePayCycle(state, undefined, TODAY)
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })
    const spec = parseToolQuery('como va el mes del negocio', '¿Cómo va el mes del negocio?', {
      activeProfile: 'business',
    })!
    const answer = buildToolAnswer(spec, state, TODAY, projection, cycle)
    expect(answer.kind).toBe('clarify')
    if (answer.kind === 'clarify') {
      expect(answer.title).toBe('Sin movimientos este mes')
    }
  })

  test('builds monthly P&G answer with income, expense, payroll paid and owner draws', () => {
    let state = makeBusinessState()
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: TODAY,
      recordedDateISO: TODAY,
      title: 'Ventas semana',
      category: 'Ventas',
      amount: 3_000_000,
      cashAffected: true,
      pocketDeltas: { operating: 3_000_000 },
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: TODAY,
      recordedDateISO: TODAY,
      title: 'Retiro dueño',
      category: 'Retiro del dueño',
      amount: -500_000,
      cashAffected: true,
      pocketDeltas: { operating: -500_000 },
    })
    const period = currentPayrollPeriod([15, 30], TODAY)
    let seq = 0
    const paid = payEmployeePayrollInState(state, {
      employeeId: 'emp-1',
      period,
      actualDateISO: TODAY,
      idGenerator: (prefix) => `${prefix}-${++seq}`,
    })
    if (!paid.ok || !paid.payment) throw new Error(paid.ok ? 'Missing payment' : paid.error)
    state = paid.state

    const cycle = resolvePayCycle(state, undefined, TODAY)
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })
    const spec = parseToolQuery('como va el mes del negocio', '¿Cómo va el mes del negocio?', {
      activeProfile: 'business',
    })!
    const answer = buildToolAnswer(spec, state, TODAY, projection, cycle)
    expect(answer.kind).toBe('metric')
    if (answer.kind === 'metric' && answer.detail?.kind === 'tool') {
      expect(answer.overline).toBe('Resultado del negocio')
      expect(answer.amount).toBe(3_000_000 - 500_000 - paid.payment.netPaid)
      expect(answer.detail.rows.map((row) => row.label)).toEqual([
        'Ingresos',
        'Gastos',
        'Nómina pagada',
        'Retiros del dueño',
      ])
    }
  })

  test('builds business_payroll answer for empty team and active pending run', () => {
    const emptyState = createEmptyFinancialState(TODAY)
    const emptyCycle = resolvePayCycle(emptyState, undefined, TODAY)
    const emptyProjection = projectCashFlow(emptyState, { startDateISO: TODAY, horizonDays: 30 })
    const spec = parseToolQuery('cuanto cuesta mi nomina', '¿Cuánto cuesta mi nómina?', {
      activeProfile: 'business',
    })!
    const emptyAnswer = buildToolAnswer(spec, emptyState, TODAY, emptyProjection, emptyCycle)
    expect(emptyAnswer.kind).toBe('clarify')
    if (emptyAnswer.kind === 'clarify') {
      expect(emptyAnswer.title).toBe('Sin equipo registrado')
    }

    const state = makeBusinessState()
    const cycle = resolvePayCycle(state, undefined, TODAY)
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })
    const period = currentPayrollPeriod(cycle.days, TODAY)
    const run = buildPayrollRun(state, period, TODAY)
    const answer = buildToolAnswer(spec, state, TODAY, projection, cycle)
    expect(answer.kind).toBe('metric')
    if (answer.kind === 'metric' && answer.detail?.kind === 'tool') {
      expect(answer.overline).toBe('Nómina y equipo')
      expect(answer.amount).toBe(run.totalPendingNet)
      expect(answer.detail.rows.map((row) => row.label)).toEqual([
        'Total periodo',
        'PILA patronal estimada / mes',
        'Provisión prestaciones / mes',
      ])
    }
  })
})
