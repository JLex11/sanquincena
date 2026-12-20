import { expect, test } from 'bun:test'
import {
  createEmptyFinancialState,
  exportBackupJson,
  importBackupJson,
  parseStoredFinancialState,
} from '../backup'
import { OPERATING_POCKET_ID } from '../pockets'
import type { MovementRule } from '../types'

const today = '2026-12-20'
const base: MovementRule = {
  id: 'music',
  kind: 'expense',
  title: 'Música',
  category: 'Ocio',
  amount: 20_000,
  frequency: 'monthly',
  pocketId: OPERATING_POCKET_ID,
  startDateISO: today,
  active: true,
}

test('la marca de suscripción sobrevive al reinicio y al respaldo sin alterar reglas históricas', () => {
  const state = createEmptyFinancialState(today)
  state.rules = [
    base,
    { ...base, id: 'app', subscription: true },
    { ...base, id: 'revista', frequency: 'semiannual', subscription: true },
  ]
  expect(parseStoredFinancialState(JSON.stringify(state))?.rules).toEqual(state.rules)
  const result = importBackupJson(exportBackupJson(state))
  if (!result.ok) throw new Error(result.error)
  expect(result.state.rules).toEqual(state.rules)
})

test('una marca inválida se descarta sin perder la regla', () => {
  for (const fields of [
    { subscription: 'true' },
    { subscription: false },
    { subscription: null },
    { subscription: true, kind: 'income' },
    { subscription: true, frequency: 'once' },
    { subscription: true, frequency: 'weekly' },
  ]) {
    const raw = JSON.stringify({
      ...createEmptyFinancialState(today),
      rules: [{ ...base, ...fields }],
    })
    expect(parseStoredFinancialState(raw)).toBeUndefined()
    const result = importBackupJson(raw)
    if (!result.ok) throw new Error(result.error)
    expect(result.state.rules[0]?.id).toBe(base.id)
    expect(result.state.rules[0]?.subscription).toBeUndefined()
  }
})
