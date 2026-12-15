import { expect, test } from 'bun:test'
import { type Income, paymentFromDraft, setupInput } from '../setup'

const salary: Income = {
  frequency: 'semimonthly',
  payday: '15/30',
  first: '',
  second: '',
  salary: 1_500_000,
}

test('un saldo en blanco no equivale a cero', () => {
  expect(setupInput(undefined, salary, [])).toMatchObject({ field: 'balance' })
  expect(setupInput(0, salary, [])).toMatchObject({ value: { openingBalance: 0 } })
})

test('el ingreso se guarda por pago, con el día de arriendo elegido', () => {
  const fixed = paymentFromDraft({ title: ' Arriendo ', day: '8', amount: 900_000 })!
  expect(setupInput(350_000, salary, [fixed])).toEqual({
    value: {
      openingBalance: 350_000,
      payCycleDays: [15, 30],
      salary: { amount: 1_500_000, days: [15, 30] },
      fixed: [{ title: 'Arriendo', category: 'Vivienda', dayOfMonth: 8, amount: 900_000 }],
    },
  })
})

test('ingreso variable omite salario y días aunque hubiera valores anteriores', () => {
  expect(setupInput(50_000, { ...salary, frequency: 'variable' }, [])).toEqual({
    value: { openingBalance: 50_000, fixed: [] },
  })
})

test('solo días conserva el calendario mensual y omite el salario', () => {
  expect(
    setupInput(
      50_000,
      { ...salary, frequency: 'monthly', payday: 'custom', first: '31', second: '4', salary: 0 },
      [],
    ),
  ).toEqual({ value: { openingBalance: 50_000, fixed: [], payCycleDays: [31] } })
})

test('dos pagos requieren días válidos y distintos', () => {
  for (const second of ['', '0', '32', '10']) {
    expect(setupInput(10, { ...salary, payday: 'custom', first: '10', second }, [])).toMatchObject({
      field: 'days',
    })
  }
})

test('un pago personalizado requiere nombre, monto y día explícitos', () => {
  const draft = { title: 'Colegio', amount: 250_000, day: '31' }
  expect(paymentFromDraft(draft)).toMatchObject({
    title: 'Colegio',
    dayOfMonth: 31,
    amount: 250_000,
  })
  for (const change of [{ day: '' }, { day: '32' }, { day: '0' }, { amount: 0 }, { title: ' ' }]) {
    expect(paymentFromDraft({ ...draft, ...change })).toBeUndefined()
  }
})
