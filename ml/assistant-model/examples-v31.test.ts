import { expect, test } from 'bun:test'
import { buildV3Samples } from './build-dataset'
import { buildV31Examples } from './examples-v31'
import { validateModelOutput } from './schema'

const split = buildV31Examples()
const rows = [...split.train, ...split.eval]
function body(input: string) {
  return input
    .slice(input.indexOf('\n') + 1)
    .normalize('NFD')
    .replace(/[¿?¡!\p{M}]/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

test('v3.1 keeps disjoint normalized bodies across original and new data', () => {
  const previous = buildV3Samples()
  const previousRows = [...previous.train, ...previous.eval]
  const seen = new Set(previousRows.map((row) => body(row.messages[1]!.content)))
  expect(rows.filter((row) => seen.has(body(row.user)))).toEqual([])
  expect(new Set(rows.map((row) => body(row.user))).size).toBe(rows.length)
  expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length)
  expect(rows.filter((row) => validateModelOutput(row.task, row.output).length)).toEqual([])
  expect(split.eval).toHaveLength(60)
  expect(split.train).toHaveLength(852)
  expect(buildV31Examples()).toEqual(split)
})

test('names are copied verbatim and held-out recipients and merchants stay unseen', () => {
  const names = new Set<string>()
  for (const row of rows) {
    const output = row.output
    if (!('merchant' in output) || !output.merchant) continue
    expect(row.user.slice(row.user.indexOf('\n') + 1)).toContain(output.merchant)
    if (row.id.startsWith('v31-train-')) names.add(output.merchant.toLowerCase())
    else expect(names.has(output.merchant.toLowerCase())).toBe(false)
  }
  expect(split.eval[0]).toMatchObject({
    user: '[INBOX] today=2026-12-11 issuer=nequi\nNequi: Enviaste $64.500 a PEDRO LUIS GOMEZ. Si no reconoces el movimiento avisanos.',
    output: { status: 'tx', type: 'transfer_out', merchant: 'PEDRO LUIS GOMEZ', amount: 64500 },
  })
})

test('marketing and real disbursements have paired amounts and rejection labels stay diverse', () => {
  for (const samples of [split.train, split.eval]) {
    const offers: string[] = []
    const deposits: string[] = []
    const reasons = new Set<string>()
    for (const { output, user } of samples) {
      if (!('status' in output)) continue
      if (output.status === 'reject') {
        reasons.add(output.reason)
        if (output.reason === 'marketing')
          offers.push(user.match(/\$[\d.]+/)![0].replace(/\D/g, ''))
      } else if ('type' in output && output.type === 'income') deposits.push(String(output.amount))
    }
    expect(offers.length).toBeGreaterThan(0)
    expect(deposits).toEqual(offers)
    expect(reasons.size).toBe(10)
  }
})
