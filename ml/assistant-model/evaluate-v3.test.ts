import { expect, test } from 'bun:test'
import { evaluate } from './evaluate-v3'

test('cuenta por separado los rechazos inválidos y los falsos movimientos', () => {
  const rows = ['credit', 'incomplete', 'offer'].map((id) => ({
    id,
    task: 'INBOX' as const,
    expected: { status: 'reject', reason: 'marketing' },
  }))
  const result = evaluate(
    'v31',
    rows,
    new Map([
      ['credit', '[2,50000,"income","COP"]'],
      ['incomplete', '[0,99]'],
      ['offer', '[0,2]'],
    ]),
  )
  expect(result.scores.ALL).toMatchObject({
    correctRejection: { hits: 1, total: 3 },
    falseTransaction: { hits: 1, total: 3 },
    schema: { hits: 2, total: 3 },
  })
})

test('la evaluación penaliza ausencias, montos inventados y respuestas inválidas', () => {
  const examples = ['v3-regression-weekend', 'missing', 'invalid', 'right'].map((id) => ({
    id,
    task: 'CHAT' as const,
    expected: { intent: 'unknown' },
  }))
  const answers = new Map([
    ['v3-regression-weekend', '[1,45000]'],
    ['invalid', '[1,'],
    ['right', '[0]'],
  ])
  const result = evaluate('positional', examples, answers)
  expect(result.scores.ALL).toMatchObject({
    schema: { hits: 2, total: 4 },
    present: { hits: 3, total: 4 },
    exact: { hits: 1, total: 4 },
    amount: { hits: 0, total: 1 },
    regressions: { hits: 0, total: 1 },
  })
  expect(Object.keys(result.regressions)).toEqual(['v3-regression-weekend'])
  expect(() => evaluate('positional', [], answers)).toThrow('Unknown prediction')
})
