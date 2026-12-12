import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { LocalModelTask } from '../../src/domain/localModel/contract'
import { decodeV3 } from '../../src/domain/localModel/v3'
import { evaluate } from './evaluate-v3'

type Reference = { id: string; task: LocalModelTask; expected: Record<string, unknown> }
const fields = [
  'amount',
  'date',
  'direction',
  'currency',
  'kind',
  'type',
  'monthlyPayment',
  'paid',
  'installmentsCount',
  'isInstallment',
  'horizonDays',
] as const

// Compare each field to the same example in Q8. A gain in one row must not hide a loss in another.
export function compare(
  rows: Reference[],
  baseline: Map<string, string>,
  answers: Map<string, string>,
) {
  const scores = evaluate('v31', rows, answers).scores
  const losses: Record<string, string[]> = {}
  const gains: Record<string, string[]> = {}
  const unsafe = new Set<string>()
  const changedAmounts: string[] = []
  for (const { id, task, expected } of rows) {
    const before = baseline.get(id)
    const after = answers.get(id)
    if (before === undefined || after === undefined) throw new Error(`Missing prediction ${id}`)
    const b: Record<string, unknown> = { ...decodeV3(task, 'v31', before) }
    const a: Record<string, unknown> = { ...decodeV3(task, 'v31', after) }
    function check(key: string, wasRight: boolean, isRight: boolean) {
      if (wasRight === isRight) return
      const group = wasRight ? losses : gains
      group[key] ??= []
      group[key].push(id)
      if (wasRight && key !== 'exact') unsafe.add(id)
    }
    check('exact', isDeepStrictEqual(b, expected), isDeepStrictEqual(a, expected))
    for (const key of fields) check(key, b[key] === expected[key], a[key] === expected[key])
    // An invalid response drops every field. Distinguish it from a valid but wrong amount.
    if (
      typeof expected.amount === 'number' &&
      b.amount === expected.amount &&
      typeof a.amount === 'number' &&
      a.amount !== expected.amount
    )
      changedAmounts.push(id)
    if (expected.status === 'reject') check('avoidedFalseTx', b.status !== 'tx', a.status !== 'tx')
  }
  return { scores, losses, gains, financialRegressions: [...unsafe], changedAmounts }
}

function read(path: string) {
  return readFileSync(path, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
}

if (import.meta.main) {
  const [folder, ...variants] = process.argv.slice(2)
  if (!folder || !variants.length)
    throw new Error('Usage: bun compare-v31.ts <folder with q8.jsonl> q6_k q5_k_m q4_k_m q4_0')
  const rows: Reference[] = read(join(import.meta.dir, 'data/v31/v31-eval.jsonl'))
  function predictions(name: string) {
    const answers = new Map<string, string>()
    for (const { id, prediction } of read(join(folder!, `${name}.jsonl`))) {
      if (typeof id !== 'string' || typeof prediction !== 'string' || answers.has(id))
        throw new Error(`Bad prediction ${id}`)
      answers.set(id, prediction)
    }
    return answers
  }
  const baseline = predictions('q8')
  const results = Object.fromEntries(
    ['q8', ...variants].map((name) => [
      name,
      compare(rows, baseline, name === 'q8' ? baseline : predictions(name)),
    ]),
  )
  console.log(JSON.stringify(results, null, 2))
}
