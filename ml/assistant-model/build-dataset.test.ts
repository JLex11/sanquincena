import { expect, test } from 'bun:test'
import { buildV3Samples } from './build-dataset'
import type { ChatMLSample } from './schema'

const split = buildV3Samples()
const rows = [...split.train, ...split.eval]
const prompt = (row: ChatMLSample) => row.messages[1]!.content.toLowerCase().trim()
const output = (row: ChatMLSample) => JSON.parse(row.messages[2]!.content)
const body = (row: ChatMLSample) =>
  prompt(row)
    .split('\n')
    .slice(1)
    .join(' ')
    .normalize('NFD')
    .replace(/[¿?¡!\p{M}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

test('v3 is reproducible and keeps matching utterances together across context changes', () => {
  expect(Bun.hash(JSON.stringify(buildV3Samples()))).toBe(Bun.hash(JSON.stringify(split)))
  expect(new Set(rows.map(prompt)).size).toBe(rows.length)
  expect(new Set(rows.map((row) => row.meta.id)).size).toBe(rows.length)
  const train = new Set(split.train.map(body))
  expect(split.eval.filter((row) => train.has(body(row))).map(body)).toEqual([])
})

test('v3 holds out the observed misses and model regressions', () => {
  const reserved = split.eval.filter((row) => row.meta.id.startsWith('v3-regression-'))
  expect(split.train.some((row) => row.meta.id.startsWith('v3-regression-'))).toBe(false)
  for (const [text, period] of [
    ['llego a finde', 'weekend'],
    ['llego a finde mes', 'this_month'],
  ]) {
    const matches = reserved.filter((row) => body(row) === text)
    expect(matches.length).toBeGreaterThan(0)
    for (const row of matches)
      expect(output(row)).toMatchObject({ intent: 'query_projection', period })
  }
  const label = (id: string) =>
    output(reserved.find((row) => row.meta.id === `v3-regression-${id}`)!)
  expect(label('uber')).toEqual({ status: 'reject', reason: 'marketing' })
  expect(label('income')).toMatchObject({ kind: 'income', amount: 2500000 })
  expect(label('merchant')).toMatchObject({ merchant: 'El Fogón Paisa', amount: 55460 })
  expect(label('horizon')).toEqual({
    intent: 'query_projection',
    queryKind: 'projection',
    horizonDays: 60,
  })
})

test('mark_paid does not invent amounts when only a bill name is provided', () => {
  const bills = rows.filter(
    (row) =>
      output(row).intent === 'mark_paid' &&
      /^(ya pague |listo el pago de |marca como pagado )/.test(body(row)),
  )
  expect(bills.length).toBeGreaterThan(0)
  for (const bill of bills) expect(output(bill)).not.toHaveProperty('amount')
})
