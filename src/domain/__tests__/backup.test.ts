import { describe, expect, test } from 'bun:test'
import {
  createEmptyFinancialState,
  createSampleFinancialState,
  exportBackupJson,
  importBackupJson,
} from '../backup'
import { recordDebtInstallment, reverseDebtInstallment } from '../debtPayment'
import { type AppPreferences, SCHEMA_VERSION } from '../types'

describe('backup', () => {
  test('preserves valid debt payment history, including negative amortization and legacy missing history', () => {
    const state = createEmptyFinancialState('2026-01-01')
    state.debts = [
      {
        id: 'debt',
        name: 'Préstamo',
        kind: 'loan',
        balance: 100_000,
        monthlyPayment: 100,
        annualRateEA: 0.5,
        cutoffDay: 1,
        paymentDay: 5,
        extraPayments: [],
        active: true,
      },
    ]
    expect(importBackupJson(exportBackupJson(state)).ok).toBe(true)
    const paid = recordDebtInstallment(state, 'debt', '2026-01-05', 'pay-1')
    expect(paid.ok).toBe(true)
    if (!paid.ok) return
    expect(paid.state.debts[0]!.payments![0]!.principal).toBeLessThan(0)
    const imported = importBackupJson(exportBackupJson(paid.state))
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    const reversed = reverseDebtInstallment(imported.state, 'debt')
    expect(reversed.ok).toBe(true)
    if (reversed.ok) {
      expect(reversed.state.debts[0]!.balance).toBe(100_000)
      expect(reversed.state.pockets.operatingBalance).toBe(0)
    }
  })

  test('rejects contradictory debt payments and duplicate payment identifiers', () => {
    const state = createEmptyFinancialState('2026-01-01')
    const payment = {
      id: 'pay-1',
      paidDateISO: '2026-01-05',
      dueDateISO: '2026-01-05',
      payment: 1,
      interest: 0,
      principal: 1,
      startingBalance: 101,
      endingBalance: 100,
      cashDebited: true,
    }
    state.debts = [
      {
        id: 'debt',
        name: 'Préstamo',
        kind: 'loan',
        balance: 100,
        monthlyPayment: 1,
        annualRateEA: 0,
        cutoffDay: 1,
        paymentDay: 5,
        extraPayments: [],
        active: true,
        payments: [payment],
      },
    ]
    expect(importBackupJson(exportBackupJson(state)).ok).toBe(true)
    state.debts[0]!.payments = [{ ...payment, startingBalance: 1_000_000 }]
    expect(importBackupJson(exportBackupJson(state)).ok).toBe(false)
    state.debts[0]!.payments = [{ ...payment, principal: 2 }]
    expect(importBackupJson(exportBackupJson(state)).ok).toBe(false)
    state.debts[0]!.payments = [payment, { ...payment, reversed: true }]
    expect(importBackupJson(exportBackupJson(state)).ok).toBe(false)
    state.debts[0]!.payments = [{ ...payment, id: ' ' }]
    expect(importBackupJson(exportBackupJson(state)).ok).toBe(false)
  })

  test('accepts floating point representation differences in legacy payment amounts', () => {
    const state = createEmptyFinancialState('2026-01-01')
    state.debts = [
      {
        id: 'debt',
        name: 'Préstamo',
        kind: 'loan',
        balance: 100.2,
        monthlyPayment: 0.3,
        annualRateEA: 0,
        cutoffDay: 1,
        paymentDay: 5,
        extraPayments: [],
        active: true,
        payments: [
          {
            id: 'pay-1',
            paidDateISO: '2026-01-05',
            dueDateISO: '2026-01-05',
            payment: 0.3,
            interest: 0.2,
            principal: 0.1,
            startingBalance: 100.3,
            endingBalance: 100.2,
            cashDebited: true,
          },
        ],
      },
    ]
    expect(importBackupJson(exportBackupJson(state)).ok).toBe(true)
  })
  test('rejects unsafe numbers while retaining historical rates above current UI limits', () => {
    const state = createEmptyFinancialState('2026-01-01')
    state.pockets.remuneratedBalance = 1e200
    expect(importBackupJson(JSON.stringify(state)).ok).toBe(false)
    state.pockets.remuneratedBalance = 1_000
    state.pockets.remuneratedRateEA = 1e200
    expect(importBackupJson(JSON.stringify(state)).ok).toBe(false)
    state.pockets.remuneratedRateEA = 11
    expect(importBackupJson(JSON.stringify(state)).ok).toBe(true)
  })
  test('rejects duplicate entity IDs and inconsistent occurrence identities', () => {
    const duplicate = createSampleFinancialState('2026-03-15')
    duplicate.rules.push({ ...duplicate.rules[0]! })
    expect(importBackupJson(exportBackupJson(duplicate)).ok).toBe(false)

    const mismatched = createSampleFinancialState('2026-03-15')
    mismatched.exceptions['sample-sal-1:2026-04-15'] = {
      key: 'sample-sal-1:2026-04-15',
      ruleId: 'sample-sal-1',
      originalDateISO: '2026-05-15',
      skipped: true,
    }
    expect(importBackupJson(exportBackupJson(mismatched)).ok).toBe(false)
  })
  test('createEmptyFinancialState creates uninitialized state with zeroed pockets', () => {
    const empty = createEmptyFinancialState('2026-03-15')
    expect(empty.schemaVersion).toBe(SCHEMA_VERSION)
    expect(empty.initialized).toBe(false)
    expect(empty.pockets.operatingBalance).toBe(0)
    expect(empty.pockets.remuneratedBalance).toBe(0)
    expect(empty.rules).toEqual([])
  })

  test('createSampleFinancialState builds valid generic Colombian dataset', () => {
    const sample = createSampleFinancialState('2026-03-15')
    expect(sample.initialized).toBe(true)
    expect(sample.debts.length).toBeGreaterThanOrEqual(1)
    expect(sample.receivables.length).toBeGreaterThanOrEqual(1)
    expect(sample.rules.some((r) => r.frequency === 'semiannual')).toBe(true)
    expect(sample.rules.some((r) => r.frequency === 'monthly_buffer')).toBe(true)
  })

  test('exportBackupJson and importBackupJson round-trip state and preferences cleanly', () => {
    const sample = createSampleFinancialState('2026-03-15')
    const prefs: AppPreferences = {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
    }
    const raw = exportBackupJson(sample, prefs)
    const res = importBackupJson(raw)

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.state).toEqual(sample)
      expect(res.preferences).toEqual(prefs)
    }
  })

  test('importBackupJson rejects corrupt JSON, bad schemaVersion, invalid dates, and neutralizes __proto__', () => {
    expect(importBackupJson('').ok).toBe(false)
    expect(importBackupJson('{bad').ok).toBe(false)
    expect(importBackupJson('null').ok).toBe(false)
    expect(importBackupJson('[]').ok).toBe(false)

    const sample = createSampleFinancialState('2026-03-15')
    const exported = JSON.parse(exportBackupJson(sample)) as Record<string, unknown>
    expect(importBackupJson(JSON.stringify({ ...exported, schemaVersion: 99 })).ok).toBe(false)

    const badDate = createEmptyFinancialState('2026-03-15')
    ;(badDate as unknown as Record<string, unknown>).anchorDateISO = '2026-02-30'
    expect(importBackupJson(JSON.stringify(badDate)).ok).toBe(false)

    const pollutedJson = exportBackupJson(createEmptyFinancialState('2026-03-15')).replace(
      '{',
      '{"__proto__":{"polluted":true},',
    )
    const pollutedRes = importBackupJson(pollutedJson)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(pollutedRes.ok).toBe(true)
  })
})
