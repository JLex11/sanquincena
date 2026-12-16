import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { recordDebtInstallment, reverseDebtInstallment } from '../../../domain/debtPayment'
import type { BankReceipt } from '../../../domain/inbox/bankResolution'
import { movementHistory } from '../../hoy/movementHistory'
import { debtSplitReceipt } from '../debtSplitReceipt'

test('solo los vínculos de varios pagos salientes abren un reparto de consulta', () => {
  const state = createEmptyFinancialState('2026-12-01')
  const receipt: BankReceipt = {
    kind: 'existing',
    entryId: 'a',
    entryIds: ['a', 'b'],
    direction: 'expense',
  }
  expect(debtSplitReceipt(state, receipt)).toEqual({
    title: '2 pagos vinculados',
    params: { linkedEntryIds: ['a', 'b'] },
  })
  expect(debtSplitReceipt(state, { ...receipt, direction: 'income' })).toBeUndefined()
  expect(debtSplitReceipt(state, { ...receipt, entryIds: undefined })).toBeUndefined()
})

test('el recibo original muestra el reparto corregido hasta deshacerlo', () => {
  const date = '2026-12-15'
  const state = createEmptyFinancialState('2026-12-01')
  state.debts = [
    {
      id: 'loan',
      kind: 'loan',
      name: 'Danilo',
      balance: 500000,
      monthlyPayment: 420000,
      paymentDay: 15,
      cutoffDay: 1,
      annualRateEA: 0,
      extraPayments: [],
      active: true,
    },
  ]
  state.debts.push({ ...state.debts[0]!, id: 'other', name: 'Gimnasio' })
  const bank = { pocketId: 'remunerated', paidDateISO: date, groupId: 'group' }
  function applied(result: ReturnType<typeof recordDebtInstallment>) {
    if (!result.ok) throw Error(result.error)
    return result.state
  }
  const first = applied(recordDebtInstallment(state, 'loan', date, 'a', date, false, 200000, bank))
  const original = applied(
    recordDebtInstallment(first, 'other', date, 'b', date, false, 220000, bank),
  )
  const entryIds = original.ledger!.map((entry) => entry.id)
  const receipt: BankReceipt = {
    kind: 'debt',
    entryId: entryIds[0]!,
    entryIds,
    direction: 'expense',
  }
  expect(debtSplitReceipt(original, receipt)?.title).toBe('Pago de 2 deudas')
  expect(movementHistory(original, date, []).rows.map((row) => row.debtGroupId)).toEqual([
    'group',
    'group',
  ])
  const cancelFirst = applied(reverseDebtInstallment(original, 'loan', date, 'a', 'group', true))
  const cancelBoth = applied(reverseDebtInstallment(cancelFirst, 'other', date, 'b', 'group', true))
  const corrected = applied(
    recordDebtInstallment(cancelBoth, 'loan', date, 'c', date, false, 420000, {
      ...bank,
      revision: 1,
    }),
  )
  expect(debtSplitReceipt(corrected, receipt)).toEqual({
    title: 'Pago de una deuda',
    params: { groupId: 'group' },
  })
  expect(
    movementHistory(corrected, date, []).rows.map((row) => [row.debtGroupId, row.amount]),
  ).toEqual([['group', -420000]])
  const undone = applied(reverseDebtInstallment(corrected, 'loan', date, 'c', 'group'))
  expect(debtSplitReceipt(undone, receipt)).toBeUndefined()
  expect(movementHistory(undone, date, []).rows).toHaveLength(0)
  expect(debtSplitReceipt(undone, { ...receipt, kind: 'existing' })).toBeUndefined()
})
