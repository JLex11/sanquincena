import { describe, expect, test } from 'bun:test'
import {
  createEmptyFinancialState,
  createSampleFinancialState,
  exportBackupJson,
  importBackupJson,
} from '../backup'
import { recordDebtInstallment, reverseDebtInstallment } from '../debtPayment'
import { createDefaultPockets, OPERATING_POCKET_ID } from '../pockets'
import { type AppPreferences, type FinancialState, type Pocket, SCHEMA_VERSION } from '../types'

const TODAY = '2026-03-15'
const OUTDATED_SCHEMA_ERROR = 'Respaldo de una versión anterior; solo se migra desde la versión 3.'

function pocket(
  id: string,
  name: string,
  balance: number,
  rateEA = 0,
  extra: Partial<Pocket> = {},
): Pocket {
  return { id, name, balance, rateEA, createdAtISO: TODAY, ...extra }
}

/** v3 fixture with three pockets, including a user-created one, and ledger deltas. */
function createDynamicPocketState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.pockets = [
    pocket(OPERATING_POCKET_ID, 'Cuenta operativa', 1_200_000, 0, { system: true }),
    pocket('remunerated', 'Bolsillo remunerado', 2_500_000, 0.11),
    pocket('pk-1', 'Viaje', 800_000),
  ]
  state.ledger = [
    {
      id: 'le-opening',
      kind: 'opening_balance',
      effectiveDateISO: TODAY,
      recordedDateISO: TODAY,
      amount: 4_500_000,
      pocketDeltas: { [OPERATING_POCKET_ID]: 1_200_000, remunerated: 2_500_000, 'pk-1': 800_000 },
      cashAffected: true,
      title: 'Saldo inicial',
      category: 'Apertura',
    },
    {
      id: 'le-expense',
      kind: 'rule_payment',
      effectiveDateISO: TODAY,
      recordedDateISO: TODAY,
      amount: -150_000,
      pocketDeltas: { 'pk-1': -150_000 },
      cashAffected: true,
      title: 'Hotel',
      category: 'Viaje',
    },
    {
      id: 'le-transfer',
      kind: 'pocket_transfer',
      effectiveDateISO: TODAY,
      recordedDateISO: TODAY,
      amount: 0,
      pocketDeltas: { remunerated: -300_000, 'pk-1': 300_000 },
      cashAffected: true,
      title: 'Ahorro al viaje',
      category: 'Transferencia',
    },
  ]
  state.rules = [
    {
      id: 'rule-viaje',
      title: 'Hotel',
      kind: 'expense',
      amount: 150_000,
      frequency: 'once',
      startDateISO: TODAY,
      pocketId: 'pk-1',
      category: 'Viaje',
      active: true,
    },
  ]
  return state
}

function expectPocketRejected(mutate: (state: FinancialState) => void, hint?: string): void {
  const state = createDynamicPocketState()
  mutate(state)
  const result = importBackupJson(JSON.stringify(state))
  expect(result.ok).toBe(false)
  if (!result.ok && hint !== undefined) {
    expect(result.error).toContain(hint)
  }
}

function pocketBalance(state: FinancialState, id: string): number | undefined {
  return state.pockets.find((item) => item.id === id)?.balance
}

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
      expect(pocketBalance(reversed.state, OPERATING_POCKET_ID)).toBe(0)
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
    expectPocketRejected((state) => {
      state.pockets = state.pockets.map((item) =>
        item.id === 'remunerated' ? { ...item, balance: 1e200 } : item,
      )
    }, 'Saldo inválido')
    expectPocketRejected((state) => {
      state.pockets = state.pockets.map((item) =>
        item.id === 'remunerated' ? { ...item, balance: Number.POSITIVE_INFINITY } : item,
      )
    }, 'Saldo inválido')

    const state = createDynamicPocketState()
    state.pockets = state.pockets.map((item) =>
      item.id === 'remunerated' ? { ...item, rateEA: 1e200 } : item,
    )
    expect(importBackupJson(JSON.stringify(state)).ok).toBe(false)
    state.pockets = state.pockets.map((item) =>
      item.id === 'remunerated' ? { ...item, rateEA: 11 } : item,
    )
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

  test('round-trips the payroll profile and drops a corrupt one without losing the state', () => {
    const state = createEmptyFinancialState(TODAY)
    state.initialized = true
    state.payroll = {
      version: 1,
      enabled: true,
      salaryMode: 'manual',
      salaryRuleIds: [],
      manualMonthlySalary: 3_000_000,
      salaryInputMode: 'gross',
      employmentStartISO: '2026-01-01',
      employmentStartSource: 'manual',
      variableMonthlyPay: 0,
      transportAllowanceMode: 'auto',
      vacationTakenByYear: {},
      vacationCarryoverDays: 0,
      parametersOverrides: {},
      cesantiasAcknowledged: {},
      dismissedPeriodKeys: [],
      schedule: {
        prima: true,
        intereses: true,
        cesantiasReminder: true,
        pocketId: OPERATING_POCKET_ID,
      },
      scheduled: [],
      createdAtISO: TODAY,
      updatedAtISO: TODAY,
    }
    const roundTrip = importBackupJson(exportBackupJson(state))
    expect(roundTrip.ok).toBe(true)
    if (roundTrip.ok) {
      expect(roundTrip.state.payroll?.employmentStartISO).toBe('2026-01-01')
      expect(roundTrip.state.payroll?.manualMonthlySalary).toBe(3_000_000)
    }

    const corrupt = JSON.parse(exportBackupJson(state)) as Record<string, unknown>
    const wrapped = corrupt.state as Record<string, unknown>
    wrapped.payroll = { version: 1, employmentStartISO: 'not-a-date' }
    const restored = importBackupJson(JSON.stringify(corrupt))
    expect(restored.ok).toBe(true)
    if (restored.ok) {
      expect(restored.state.payroll).toBeUndefined()
      expect(restored.state.pockets.length).toBeGreaterThan(0)
    }
  })

  test('round-trips payroll salaryHistory stretches through export/import', () => {
    const state = createEmptyFinancialState(TODAY)
    state.initialized = true
    state.payroll = {
      version: 1,
      enabled: true,
      salaryMode: 'manual',
      salaryRuleIds: [],
      manualMonthlySalary: 3_000_000,
      salaryInputMode: 'gross',
      salaryHistory: [
        { effectiveFromISO: '2026-01-01', monthlyAmount: 3_000_000 },
        { effectiveFromISO: '2026-04-01', monthlyAmount: 3_600_000 },
      ],
      employmentStartISO: '2026-01-01',
      employmentStartSource: 'manual',
      variableMonthlyPay: 0,
      transportAllowanceMode: 'none',
      vacationTakenByYear: {},
      vacationCarryoverDays: 0,
      parametersOverrides: {},
      cesantiasAcknowledged: {},
      dismissedPeriodKeys: [],
      schedule: {
        prima: true,
        intereses: true,
        cesantiasReminder: true,
        pocketId: OPERATING_POCKET_ID,
      },
      scheduled: [],
      createdAtISO: TODAY,
      updatedAtISO: TODAY,
    }
    const roundTrip = importBackupJson(exportBackupJson(state))
    expect(roundTrip.ok).toBe(true)
    if (roundTrip.ok) {
      expect(roundTrip.state.payroll?.salaryHistory).toEqual([
        { effectiveFromISO: '2026-01-01', monthlyAmount: 3_000_000 },
        { effectiveFromISO: '2026-04-01', monthlyAmount: 3_600_000 },
      ])
    }
  })

  test('round-trips a v3 state with dynamic pockets, per-pocket deltas and preferences', () => {
    const state = createDynamicPocketState()
    const prefs: AppPreferences = {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
      liveActivitiesEnabled: true,
    }
    const result = importBackupJson(exportBackupJson(state, prefs))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state).toEqual(state)
    expect(result.preferences).toEqual(prefs)
    expect(result.state.pockets.map((item) => item.id)).toEqual([
      OPERATING_POCKET_ID,
      'remunerated',
      'pk-1',
    ])
    expect(result.state.ledger?.find((entry) => entry.id === 'le-transfer')?.pocketDeltas).toEqual({
      remunerated: -300_000,
      'pk-1': 300_000,
    })
  })

  test('migrates a v3 document to v4 by adding an empty goals list', () => {
    const state = createDynamicPocketState()
    const { goals: _goals, ...withoutGoals } = state
    const legacy = JSON.stringify({ ...withoutGoals, schemaVersion: 3 })
    const result = importBackupJson(legacy)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.schemaVersion).toBe(SCHEMA_VERSION)
    expect(result.state.goals).toEqual([])
  })

  test('rejects v1 and v2 backups without migrating them', () => {
    const state = createDynamicPocketState()
    for (const version of [1, 2]) {
      const bare = JSON.stringify({ ...state, schemaVersion: version })
      expect(importBackupJson(bare)).toEqual({ ok: false, error: OUTDATED_SCHEMA_ERROR })

      const envelope = JSON.stringify({
        schemaVersion: version,
        state: { ...state, schemaVersion: version },
      })
      expect(importBackupJson(envelope)).toEqual({ ok: false, error: OUTDATED_SCHEMA_ERROR })
    }
  })

  test('validates pocket invariants on import', () => {
    expectPocketRejected((state) => {
      state.pockets.push({ ...state.pockets[2]!, name: 'Otro viaje' })
    }, 'duplicado')

    expectPocketRejected((state) => {
      state.pockets = state.pockets.filter((item) => item.id !== OPERATING_POCKET_ID)
    }, 'operativa')

    expectPocketRejected((state) => {
      state.pockets = state.pockets.map((item) =>
        item.id === OPERATING_POCKET_ID ? { ...item, archived: true, balance: 0 } : item,
      )
    }, 'archivada')

    expectPocketRejected((state) => {
      state.pockets = state.pockets.map((item) =>
        item.id === OPERATING_POCKET_ID ? { ...item, rateEA: 0.1 } : item,
      )
    }, 'rendimiento')

    expectPocketRejected((state) => {
      state.pockets = state.pockets.map((item) =>
        item.id === OPERATING_POCKET_ID ? { ...item, system: false } : item,
      )
    }, 'sistema')

    expectPocketRejected((state) => {
      state.pockets = state.pockets.map((item) =>
        item.id === 'pk-1' ? { ...item, system: true } : item,
      )
    }, 'Solo la cuenta operativa')

    expectPocketRejected((state) => {
      state.pockets = state.pockets.map((item) =>
        item.id === 'pk-1' ? { ...item, name: 'bolsillo REMUNERADO' } : item,
      )
    }, 'duplicado')

    expectPocketRejected((state) => {
      state.ledger = [
        {
          ...state.ledger![0]!,
          pocketDeltas: { ...state.ledger![0]!.pocketDeltas, 'pk-99': 10_000 },
        },
      ]
    }, 'deltas')
  })

  test('round-trips pocket accountRef and qrFileName, and tolerates their absence', () => {
    const state = createDynamicPocketState()
    state.pockets = state.pockets.map((item) =>
      item.id === 'pk-1' ? { ...item, accountRef: '3001234567', qrFileName: 'qr-viaje.png' } : item,
    )
    const result = importBackupJson(exportBackupJson(state))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const restored = result.state.pockets.find((item) => item.id === 'pk-1')
    expect(restored?.accountRef).toBe('3001234567')
    expect(restored?.qrFileName).toBe('qr-viaje.png')
    expect(
      result.state.pockets.find((item) => item.id === OPERATING_POCKET_ID)?.accountRef,
    ).toBeUndefined()
  })

  test('rejects invalid pocket accountRef and qrFileName on import', () => {
    const state = createDynamicPocketState()
    const invalidRef = importBackupJson(
      exportBackupJson({
        ...state,
        pockets: state.pockets.map((item) =>
          item.id === 'pk-1' ? { ...item, accountRef: 'no válido!!' } : item,
        ),
      }),
    )
    expect(invalidRef.ok).toBe(false)

    const invalidQr = importBackupJson(
      exportBackupJson({
        ...state,
        pockets: state.pockets.map((item) =>
          item.id === 'pk-1' ? { ...item, qrFileName: '../fuera.png' } : item,
        ),
      }),
    )
    expect(invalidQr.ok).toBe(false)
  })

  test('rejects a qrFileName shared by two pockets but tolerates an empty one', () => {
    const state = createDynamicPocketState()
    const duplicated = importBackupJson(
      exportBackupJson({
        ...state,
        pockets: state.pockets.map((item) =>
          item.id === 'pk-1' || item.id === 'remunerated'
            ? { ...item, qrFileName: 'qr-compartido.png' }
            : item,
        ),
      }),
    )
    expect(duplicated.ok).toBe(false)

    const emptyQr = importBackupJson(
      exportBackupJson({
        ...state,
        pockets: state.pockets.map((item) =>
          item.id === 'pk-1' ? { ...item, qrFileName: '  ' } : item,
        ),
      }),
    )
    expect(emptyQr.ok).toBe(true)
    if (emptyQr.ok) {
      expect(emptyQr.state.pockets.find((item) => item.id === 'pk-1')?.qrFileName).toBeUndefined()
    }
  })

  test('createEmptyFinancialState creates uninitialized state with zeroed default pockets', () => {
    const empty = createEmptyFinancialState(TODAY)
    expect(empty.schemaVersion).toBe(SCHEMA_VERSION)
    expect(empty.initialized).toBe(false)
    expect(empty.pockets).toEqual(createDefaultPockets(TODAY))
    expect(empty.pockets).toHaveLength(2)
    const operating = empty.pockets.find((item) => item.id === OPERATING_POCKET_ID)
    expect(operating).toMatchObject({
      name: 'Cuenta operativa',
      balance: 0,
      rateEA: 0,
      system: true,
    })
    expect(empty.pockets.every((item) => item.balance === 0 && item.rateEA === 0)).toBe(true)
    expect(empty.rules).toEqual([])
    expect(empty.ledger).toEqual([])
    expect(importBackupJson(exportBackupJson(empty)).ok).toBe(true)
  })

  test('createSampleFinancialState builds valid generic Colombian dataset with coherent ledger', () => {
    const sample = createSampleFinancialState(TODAY)
    expect(sample.initialized).toBe(true)
    expect(sample.debts.length).toBeGreaterThanOrEqual(1)
    expect(sample.receivables.length).toBeGreaterThanOrEqual(1)
    expect(sample.rules.some((r) => r.frequency === 'semiannual')).toBe(true)
    expect(sample.rules.some((r) => r.frequency === 'monthly_buffer')).toBe(true)

    const pocketIds = new Set(sample.pockets.map((item) => item.id))
    expect(pocketIds.has(OPERATING_POCKET_ID)).toBe(true)
    expect(sample.pockets.find((item) => item.id === OPERATING_POCKET_ID)).toMatchObject({
      system: true,
      rateEA: 0,
    })

    const ledger = sample.ledger ?? []
    expect(ledger.length).toBeGreaterThan(0)
    for (const entry of ledger) {
      for (const pocketId of Object.keys(entry.pocketDeltas)) {
        expect(pocketIds.has(pocketId)).toBe(true)
      }
    }

    const opening = ledger.find((entry) => entry.kind === 'opening_balance')
    expect(opening).toBeDefined()
    if (opening === undefined) return
    expect(Object.values(opening.pocketDeltas).reduce((sum, value) => sum + value, 0)).toBe(
      opening.amount,
    )
    for (const [pocketId, delta] of Object.entries(opening.pocketDeltas)) {
      expect(pocketBalance(sample, pocketId)).toBe(delta)
    }

    expect(importBackupJson(exportBackupJson(sample)).ok).toBe(true)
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

describe('debt colorPreset (wallet card)', () => {
  function stateWithDebt(colorPreset?: string): FinancialState {
    const state = createDynamicPocketState()
    state.debts = [
      {
        id: 'debt-1',
        name: 'Tarjeta Nu',
        kind: 'credit_card',
        balance: 3_200_000,
        monthlyPayment: 400_000,
        annualRateEA: 0.268,
        cutoffDay: 10,
        paymentDay: 28,
        extraPayments: [],
        active: true,
        ...(colorPreset !== undefined ? { colorPreset: colorPreset as never } : {}),
      },
    ]
    return state
  }

  test('round-trips a valid preset', () => {
    const result = importBackupJson(exportBackupJson(stateWithDebt('terracota')))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.debts[0]?.colorPreset).toBe('terracota')
  })

  test('tolerates absence (legacy debts)', () => {
    const result = importBackupJson(exportBackupJson(stateWithDebt()))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.debts[0]?.colorPreset).toBeUndefined()
  })

  test('drops an unknown preset instead of rejecting the whole document', () => {
    const result = importBackupJson(exportBackupJson(stateWithDebt('preset_del_futuro')))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.debts[0]?.colorPreset).toBeUndefined()
    expect(result.state.debts[0]?.name).toBe('Tarjeta Nu')
  })
})
