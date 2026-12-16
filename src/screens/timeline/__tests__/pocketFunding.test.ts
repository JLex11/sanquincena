import { expect, test } from 'bun:test'
import type { PocketAvailability } from '../../../domain/safeToSpend'
import { pocketFunding } from '../pocketFunding'

const row: PocketAvailability = {
  balance: 150000,
  committed: 100000,
  goalReserved: 0,
  remaining: 50000,
  outflows: [
    {
      id: 'a',
      key: 'a',
      dateISO: '2026-12-15',
      scheduledDateISO: '2026-12-15',
      title: 'Servicios',
      category: 'Servicios',
      amount: 100000,
      direction: 'out',
      source: 'rule',
      status: 'pending',
      pocketId: 'operating',
    },
  ],
}

test('un pago completo o parcial de lo reservado no se descuenta dos veces', () => {
  expect(pocketFunding(row, 100000, 'a')).toEqual({ covered: true })
  expect(pocketFunding(row, 70000, 'a')).toEqual({ covered: true })
  expect(pocketFunding(row, 70000, 'b').warning).toContain('$20.000')
})

test('una transferencia distingue saldo, metas y compromisos', () => {
  const goal = { ...row, remaining: 0, goalReserved: 50000 }
  expect(pocketFunding(row, 50000).covered).toBe(true)
  expect(pocketFunding(goal, 50000).warning).toContain('tu meta')
  expect(pocketFunding(goal, 70000).warning).toContain('meta y pagos pendientes')
  expect(pocketFunding(goal, 151000).warning).toContain('negativo')
  expect(pocketFunding(undefined, 1).covered).toBe(false)
})
