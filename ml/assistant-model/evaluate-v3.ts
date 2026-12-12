import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { LocalModelTask } from '../../src/domain/localModel/contract'
import { decodeV3, type FormatV3 } from '../../src/domain/localModel/v3'

type Example = { id: string; task: LocalModelTask; expected: Record<string, unknown> }

function readLines(path: string) {
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

export function evaluate(format: FormatV3, rows: Example[], predictions: Map<string, string>) {
  const scores: Record<string, Record<string, { hits: number; total: number }>> = {}
  const regressions: Record<string, unknown> = {}
  const ids = new Set<string>()
  for (const { id, task, expected } of rows) {
    if (ids.has(id)) throw new Error(`Repeated reference ${id}`)
    ids.add(id)
    const raw = predictions.get(id)
    const result = raw === undefined ? null : decodeV3(task, format, raw)
    const exact = isDeepStrictEqual(result, expected)
    const actual: Record<string, unknown> = { ...result }
    function score(field: string, hit: boolean) {
      for (const group of ['ALL', task]) {
        scores[group] ??= {}
        const counters = scores[group]
        counters[field] ??= { hits: 0, total: 0 }
        const counter = counters[field]
        counter.total++
        if (hit) counter.hits++
      }
    }
    score('present', raw !== undefined)
    score('schema', result !== null)
    score('exact', exact)
    if (expected.status === 'reject') {
      score('correctRejection', exact)
      score('falseTransaction', actual.status === 'tx')
    }
    if (expected.merchant !== undefined) score('literalName', actual.merchant === expected.merchant)
    if (id.startsWith('v31-eval-')) score('additionalCases', exact)
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      score(key, actual[key] === expected[key])
    }
    if (id.startsWith('v3-regression-')) {
      score('regressions', exact)
      if (!exact) regressions[id] = { expected, raw }
    }
  }
  for (const id of predictions.keys()) if (!ids.has(id)) throw new Error(`Unknown prediction ${id}`)
  return { scores, regressions }
}

if (import.meta.main) {
  const directory = process.argv[2]
  if (!directory) throw new Error('Usage: bun run evaluate-v3.ts <extracted results directory>')
  const v31 = process.argv.includes('--v31')
  const formats: FormatV3[] = v31 ? ['v31'] : ['compact', 'positional']
  for (const format of formats) {
    const rows: Example[] = readLines(
      join(import.meta.dir, v31 ? 'data/v31' : 'data/v3', `${format}-eval.jsonl`),
    )
    const predictions = new Map<string, string>()
    for (const { id, prediction } of readLines(join(directory, format, 'predictions.jsonl'))) {
      if (typeof id !== 'string' || typeof prediction !== 'string' || predictions.has(id))
        throw new Error(`Malformed or repeated prediction ${id}`)
      predictions.set(id, prediction)
    }
    const { scores, regressions } = evaluate(format, rows, predictions)
    if (v31) {
      for (const group of ['baseline', 'new']) {
        const subset = rows.filter((r) => r.id.startsWith('v31-eval-') === (group === 'new'))
        const ids = new Set(subset.map((r) => r.id))
        const answers = new Map([...predictions].filter(([id]) => ids.has(id)))
        const metrics = evaluate(format, subset, answers)
        console.log(group, JSON.stringify(metrics.scores.ALL))
      }
    }
    for (const [task, fields] of Object.entries(scores)) {
      console.log(
        format,
        task,
        Object.entries(fields)
          .map(([key, { hits, total }]) => `${key}=${hits}/${total}`)
          .join(' '),
      )
    }
    console.log('Regressions missed', JSON.stringify(regressions))
  }
}
