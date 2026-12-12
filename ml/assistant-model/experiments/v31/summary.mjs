import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compare } from '../../compare-v31.ts'

const p = process.argv[2] || import.meta.dir
const read = (name) => readFileSync(join(p, name), 'utf8').trimEnd().split('\n')
const rows = JSON.parse(read('rows.json').join('\n'))
const parse = (name) => read(`${name}.tsv`).map((line) => line.split('\t'))
function check(rows, a, b) {
  if (a.length !== rows.length || b.length !== rows.length) throw Error('wrong number of cases')
  const answers = (v) => new Map(rows.map(({ id }, i) => [id, v[i][6] === '1' ? v[i][8] : '']))
  const changes = rows.flatMap(({ id }, i) =>
    a[i].slice(6).join('\t') === b[i].slice(6).join('\t')
      ? []
      : [{ id, before: a[i].slice(6), after: b[i].slice(6) }],
  )
  const { scores, ...diff } = compare(rows, answers(a), answers(b))
  const { schema, exact, amount, date, direction, currency, correctRejection, literalName } =
    scores.ALL
  return {
    changes,
    ...diff,
    schema,
    exact,
    amount,
    date,
    direction,
    currency,
    correctRejection,
    literalName,
  }
}
function median(arr) {
  const x = arr.toSorted((a, b) => a - b)
  return (x[Math.floor(x.length / 2)] + x[Math.floor((x.length - 1) / 2)]) / 2
}
function metrics(x) {
  const ms = x.map((r) => +r[0]).sort((a, b) => a - b)
  return {
    n: ms.length,
    median: median(ms),
    p90: ms[Math.ceil(0.9 * ms.length) - 1],
    decode: median(x.map((r) => +r[2])),
  }
}
const report = {}
if (process.argv[3] !== 'pc') {
  const baseline = parse('basecases1')
  for (const k of ['base', 'fast', 'title', 'combo']) {
    const runs = Array.from({ length: Number(process.argv[3] || 4) }, (_, i) =>
      parse(`${k}cases${i + 1}`),
    )
    const flat = runs.flat()
    const stats = {}
    for (const t of ['CHAT', 'INBOX', 'RECEIPT', 'all']) {
      const group = (run) => run.filter((_, i) => t === 'all' || rows[i % rows.length].task === t)
      stats[t] = { ...metrics(group(flat)), rounds: runs.map((x) => metrics(group(x)).median) }
    }
    report[k] = {
      stats,
      cache: flat.filter((r) => r[4] === '1').length,
      peak: Math.max(...flat.map((x) => +x[5])),
      checks: runs.map((x) => check(rows, baseline, x)),
    }
  }
}
if (!process.argv[3] || process.argv[3] === 'pc') {
  const all = readFileSync(join(import.meta.dir, '../../data/v31/v31-eval.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse)
  const readPc = (k) => [...parse(`pc${k}0`), ...parse(`pc${k}1`)]
  const a = readPc('base')
  report.pc = { base: check(all, a, a), combo: check(all, a, readPc('combo')) }
}
console.log(JSON.stringify(report, null, 2))
