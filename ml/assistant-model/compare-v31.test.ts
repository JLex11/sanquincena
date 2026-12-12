import { expect, test } from 'bun:test'
import { compare } from './compare-v31'

test('detecta pérdidas aunque otra respuesta mejore y se mantenga el total de aciertos', () => {
  const rows = ['a', 'b'].map((id) => ({
    id,
    task: 'CHAT' as const,
    expected: { intent: 'create_movement', kind: 'expense', amount: 1000 },
  }))
  const good = '[1,1000]'
  const bad = '[2,10000]'
  const baseline = new Map([
    ['a', good],
    ['b', bad],
  ])
  const result = compare(
    rows,
    baseline,
    new Map([
      ['a', bad],
      ['b', good],
    ]),
  )
  expect(result.financialRegressions).toEqual(['a'])
  expect(result.changedAmounts).toEqual(['a'])
  expect(
    compare(
      rows,
      baseline,
      new Map([
        ['a', '[1,1000,2,"Pago","2026-09-00"]'],
        ['b', good],
      ]),
    ).changedAmounts,
  ).toEqual([])
  expect(result.losses).toMatchObject({ amount: ['a'], kind: ['a'], exact: ['a'] })
  expect(result.gains).toMatchObject({ amount: ['b'], kind: ['b'], exact: ['b'] })
  expect(() => compare(rows, baseline, new Map())).toThrow('Missing prediction')
})

test('detecta fechas alteradas incluso si el nombre ya era incorrecto y separa falsas transacciones', () => {
  const rows = [
    {
      id: 'date',
      task: 'RECEIPT' as const,
      expected: {
        status: 'tx',
        kind: 'purchase',
        amount: 2000,
        direction: 'expense',
        currency: 'COP',
        merchant: 'Café',
        date: '2026-12-10',
      },
    },
    { id: 'ad', task: 'INBOX' as const, expected: { status: 'reject', reason: 'marketing' } },
  ]
  const wrongName = '[1,2000,"expense","COP","Cafe Sol",null,"2026-12-10"]'
  const result = compare(
    rows,
    new Map([
      ['date', wrongName],
      ['ad', '[0,2]'],
    ]),
    new Map([
      ['date', wrongName.replace('12-10', '12-11')],
      ['ad', '[1,90000,"expense","COP"]'],
    ]),
  )
  expect(result.losses.date).toEqual(['date'])
  expect(result.losses.avoidedFalseTx).toEqual(['ad'])
  expect(result.financialRegressions).toEqual(['date', 'ad'])
})
