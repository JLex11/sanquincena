import { expect, test } from 'bun:test'
import {
  INBOX_REJECT_REASONS,
  parseAndValidateLocalOutput,
  RECEIPT_REJECT_REASONS,
} from '../contract'
import { decodeV3, encodeV3 } from '../v3'

test('v3.1 distingue los motivos de cada tarea y mantiene el contrato anterior', () => {
  for (const [task, reasons] of [
    ['INBOX', INBOX_REJECT_REASONS],
    ['RECEIPT', RECEIPT_REJECT_REASONS],
  ] as const) {
    for (const reason of reasons) {
      const output = { status: 'reject', reason } as const
      const raw = encodeV3(task, 'v31', output)
      expect(raw).toMatch(/^\[0,\d+\]$/)
      expect(decodeV3(task, 'v31', raw)).toEqual(output)
      expect(decodeV3(task === 'INBOX' ? 'RECEIPT' : 'INBOX', 'v31', raw)).toBeNull()
      expect(decodeV3(task, 'positional', raw)).toBeNull()
    }
  }
  expect(encodeV3('INBOX', 'v31', { status: 'reject', reason: 'marketing' })).toBe('[0,2]')
  for (const raw of [
    '[0,"marketing"]',
    '[0,"2"]',
    '[0,2.5]',
    '[0,0]',
    '[0]',
    '[0,99]',
    '[0,null]',
    '[0,2,3]',
  ]) {
    expect(decodeV3('INBOX', 'v31', raw)).toBeNull()
  }
  expect(decodeV3('CHAT', 'v31', '[0]')).toEqual({ intent: 'unknown' })
  expect(decodeV3('CHAT', 'v31', '[0,2]')).toBeNull()
})

test('el formato depende del modelo, con códigos estables para gasto y Comida', () => {
  const expense = {
    intent: 'create_movement',
    kind: 'expense',
    amount: 45000,
    category: 'Comida',
    title: 'Almuerzo',
  } as const
  const compact = '{"i":1,"a":45000,"c":2,"t":"Almuerzo"}'
  const positional = '[1,45000,2,"Almuerzo"]'
  expect(encodeV3('CHAT', 'compact', expense)).toBe(compact)
  expect(encodeV3('CHAT', 'positional', expense)).toBe(positional)
  expect(decodeV3('CHAT', 'compact', compact)).toEqual(expense)
  expect(decodeV3('CHAT', 'positional', positional)).toEqual(expense)
  expect(decodeV3('CHAT', 'positional', compact)).toBeNull()
  expect(decodeV3('CHAT', 'compact', positional)).toBeNull()
  expect(parseAndValidateLocalOutput('CHAT', positional).ok).toBe(false)
})

test('conserva huecos, fecha y pago pendiente', () => {
  const saved = {
    intent: 'create_movement',
    kind: 'income',
    amount: 3000,
    date: '2026-12-10',
    paid: false,
  } as const
  const raw = '[2,3000,null,null,"2026-12-10",false]'
  expect(encodeV3('CHAT', 'positional', saved)).toBe(raw)
  expect(decodeV3('CHAT', 'positional', raw)).toEqual(saved)
  expect(decodeV3('CHAT', 'positional', '[11,null,60]')).toEqual({
    intent: 'query_projection',
    queryKind: 'projection',
    horizonDays: 60,
  })
})

test('rechaza códigos, tipos, campos y horizontes inválidos', () => {
  for (const raw of [
    '[99]',
    '[1]',
    '[1,0]',
    '[1,"100"]',
    '[1,10,99]',
    '[1,10,1,null]',
    '[1,20,1',
    '[0,1]',
    '[11,"weekend",60]',
    '[11,null,366]',
    '[11,null,1.5]',
    '[3]',
    '[9]',
  ])
    expect(decodeV3('CHAT', 'positional', raw)).toBeNull()
  for (const raw of ['{"i":1,"a":42,"unknown":1}', '{"i":0,"a":5}', '{"i":1,"a":null}'])
    expect(decodeV3('CHAT', 'compact', raw)).toBeNull()
  expect(decodeV3('INBOX', 'positional', '[0,"marketing"]')).toEqual({
    status: 'reject',
    reason: 'marketing',
  })
  expect(decodeV3('RECEIPT', 'positional', '[0,"marketing"]')).toBeNull()
})
