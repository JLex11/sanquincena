import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule } from '../amortization'
import {
  createEmptyFinancialState,
  exportBackupJson,
  importBackupJson,
  parseStoredFinancialState,
} from '../backup'
import { recordDebtInstallment, reverseDebtInstallment } from '../debtPayment'
import { syncDebtStatementInState } from '../debtStatementSync'
import { projectCashFlow } from '../projection'
import type { Debt, FinancialState } from '../types'

const today = '2026-02-01'
function fixture(overrides: Partial<Debt> = {}): FinancialState {
  const state = createEmptyFinancialState(today)
  state.initialized = true
  state.debts = [
    {
      id: 'loan',
      name: 'Préstamo',
      kind: 'loan',
      balance: 1_000_000,
      monthlyPayment: 100_000,
      annualRateEA: 0,
      cutoffDay: 1,
      paymentDay: 31,
      extraPayments: [],
      active: true,
      ...overrides,
    },
  ]
  return state
}
function sync(
  state: FinancialState,
  balance = 800_000,
  date = '2026-02-28',
  expectedDebt = state.debts[0]!,
  id = 'sync-1',
) {
  return syncDebtStatementInState(
    state,
    'loan',
    { balance, nextPaymentDateISO: date, expectedDebt },
    today,
    id,
  )
}
function synced(state: FinancialState, balance = 800_000, date = '2026-02-28') {
  const result = sync(state, balance, date)
  if (!result.ok) throw new Error(result.error)
  return result.state
}
function paid(state: FinancialState, date: string, id: string, amount?: number) {
  const result = recordDebtInstallment(state, 'loan', date, id, date, false, amount)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

describe('sincronización de préstamo con extracto', () => {
  test('actualiza saldo y primera cuota exacta sin movimientos, preservando el día de fin de mes', () => {
    const original = fixture()
    const state = synced(original)
    const debt = state.debts[0]!
    expect(state.pockets).toBe(original.pockets)
    expect(state.ledger).toBe(original.ledger)
    expect(debt.extraPayments).toBe(original.debts[0]!.extraPayments)
    expect(debt.payments).toBeUndefined()
    expect(debt.statementSyncs).toEqual([
      {
        id: 'sync-1',
        dateISO: today,
        previousBalance: 1_000_000,
        balance: 800_000,
        nextPaymentDateISO: '2026-02-28',
      },
    ])
    expect(debt.paymentDay).toBe(31)
    expect(
      generateDebtSchedule(debt, debt.scheduleStartDateISO!, 2).rows.map((r) => r.dateISO),
    ).toEqual(['2026-02-28', '2026-03-31'])
    const events = projectCashFlow(state, {
      startDateISO: today,
      horizonDays: 70,
    }).timelineEvents.filter((event) => event.source === 'debt' && !event.paid)
    expect(events.map((event) => event.scheduledDateISO)).toEqual(['2026-02-28', '2026-03-31'])
  })

  test('cambiar día ancla primera cuota y pagos subsiguientes al nuevo día', () => {
    const state = synced(fixture(), 750_000, '2026-02-20')
    const debt = state.debts[0]!
    expect(debt.paymentDay).toBe(20)
    expect(
      generateDebtSchedule(debt, debt.scheduleStartDateISO!, 2).rows.map((r) => r.dateISO),
    ).toEqual(['2026-02-20', '2026-03-20'])
  })

  test('rechaza saldos inválidos, fechas inexistentes o pasadas y referencias obsoletas', () => {
    const state = fixture()
    for (const balance of [0, -1, 1.2, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])
      expect(sync(state, balance).ok).toBe(false)
    for (const date of ['2026-02-31', '2026-02-00', '2026-01-31', '2026-2-28', '']) {
      expect(sync(state, 100, date).ok).toBe(false)
    }
    expect(sync(state, 100, today).ok).toBe(true)
    expect(sync(state, 100, '2028-02-29').ok).toBe(true)
    expect(sync(state, 100, '2026-02-28', { ...state.debts[0]! }).ok).toBe(false)
    expect(
      syncDebtStatementInState(
        state,
        'missing',
        {
          balance: 100,
          nextPaymentDateISO: today,
          expectedDebt: state.debts[0]!,
        },
        today,
        'id',
      ).ok,
    ).toBe(false)
  })

  test('rechaza tarjetas y préstamos inactivos; admite un préstamo activo con saldo previo cero', () => {
    for (const overrides of [{ kind: 'credit_card' as const }, { active: false }]) {
      const state = fixture(overrides)
      expect(sync(state).ok).toBe(false)
    }
    expect(sync(fixture({ balance: 0 })).ok).toBe(true)
  })

  test('impide sincronizar una cuota parcial abierta, aun con solo intereses pagados', () => {
    const state = fixture({ annualRateEA: 0.2 })
    const partial = paid(state, '2026-02-28', 'partial', 100)
    const result = sync(partial, 800_000, '2026-03-31')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('parcial')
    const reversed = reverseDebtInstallment(partial, 'loan', today, 'partial')
    expect(reversed.ok).toBe(true)
    if (reversed.ok) expect(sync(reversed.state).ok).toBe(true)
  })

  test('no reabre ninguna cuota vigente, incluso cuando fue registrada anticipadamente', () => {
    const initial = fixture()
    const state = paid(initial, '2026-02-28', 'old')
    for (const date of ['2026-02-27', '2026-02-28']) {
      const result = sync(state, 700_000, date)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error).toContain('registradas')
    }
    expect(sync(state, 700_000, '2026-03-01').ok).toBe(true)
    const reversed = reverseDebtInstallment(state, 'loan', today, 'old')
    expect(reversed.ok).toBe(true)
    if (reversed.ok) expect(sync(reversed.state).ok).toBe(true)
  })

  test('bloquea revertir pagos anteriores incluso con saldo igual; pagos posteriores sí se revierten', () => {
    const prior = paid(fixture(), '2026-02-28', 'prior')
    const state = synced(prior, prior.debts[0]!.balance, '2026-03-31')
    expect(reverseDebtInstallment(state, 'loan', today, 'prior').ok).toBe(false)
    const later = paid(state, '2026-03-31', 'later')
    const undo = reverseDebtInstallment(later, 'loan', '2026-03-31', 'later')
    expect(undo.ok).toBe(true)
    if (!undo.ok) return
    expect(undo.state.debts[0]!.balance).toBe(state.debts[0]!.balance)
    expect(undo.state.debts[0]!.scheduleStartDateISO).toBe('2026-03-31')
    expect(reverseDebtInstallment(undo.state, 'loan', today, 'prior').ok).toBe(false)
    const result = syncDebtStatementInState(
      undo.state,
      'loan',
      {
        balance: 700_000,
        nextPaymentDateISO: '2026-04-30',
        expectedDebt: undo.state.debts[0]!,
      },
      '2026-04-01',
      'sync-2',
    )
    expect(result.ok).toBe(true)
    if (result.ok)
      expect(result.state.debts[0]!.statementSyncs?.map((s) => s.id)).toEqual(['sync-1', 'sync-2'])
  })

  test('respaldo y ruta rápida preservan historial y rechazan entradas dañadas', () => {
    const state = synced(fixture())
    const imported = importBackupJson(exportBackupJson(state))
    expect(imported.ok).toBe(true)
    if (imported.ok)
      expect(imported.state.debts[0]!.statementSyncs).toEqual(state.debts[0]!.statementSyncs)
    expect(parseStoredFinancialState(JSON.stringify(state))?.debts[0]?.statementSyncs).toEqual(
      state.debts[0]!.statementSyncs,
    )
    const record = state.debts[0]!.statementSyncs![0]!
    for (const bad of [
      { ...record, id: '' },
      { ...record, dateISO: '2026-02-30' },
      { ...record, nextPaymentDateISO: '2026-01-31' },
      { ...record, balance: 1.2 },
      { ...record, balance: Number.MAX_SAFE_INTEGER + 1 },
      { ...record, previousBalance: -1 },
      [record, record],
    ]) {
      const corrupt: FinancialState = JSON.parse(JSON.stringify(state))
      corrupt.debts[0]!.statementSyncs = (
        Array.isArray(bad) ? bad : [bad]
      ) as Debt['statementSyncs']
      expect(parseStoredFinancialState(JSON.stringify(corrupt))).toBeUndefined()
      expect(importBackupJson(exportBackupJson(corrupt)).ok).toBe(false)
    }
  })
})
