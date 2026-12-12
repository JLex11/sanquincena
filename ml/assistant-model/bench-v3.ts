import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LocalModelTask } from '../../src/domain/localModel/contract'
import { type FormatV3, systemPromptV3 } from '../../src/domain/localModel/v3'
import { evaluate } from './evaluate-v3'

type Row = { id: string; task: LocalModelTask; input: string; expected: Record<string, unknown> }
const directory = process.argv[2]
if (!directory) throw new Error('Usage: bun run bench-v3.ts <gguf directory> [--all]')
const root = import.meta.dir
const v31 = process.argv.includes('--v31')
const baseline = process.argv.includes('--baseline-v31')
if (v31 && baseline) throw new Error('Select one model version')
const rows: Row[] = readFileSync(
  join(root, v31 || baseline ? 'data/v31/v31-eval.jsonl' : 'data/v3/compact-eval.jsonl'),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
const regression = (row: Row) => row.id.startsWith('v3-regression-')
const sample = process.argv.includes('--all')
  ? rows
  : process.argv.includes('--focus')
    ? rows.filter(
        (row) =>
          regression(row) ||
          row.id.startsWith('v31-eval-') ||
          row.input.includes('Tienes un credito preaprobado') ||
          row.input.includes('Gracias por comunicarte con soporte'),
      )
    : [
        ...rows.filter(regression),
        ...['CHAT', 'INBOX', 'RECEIPT'].flatMap((task) =>
          rows.filter((row) => row.task === task && !regression(row)).slice(0, 20),
        ),
      ]
const port = Number(process.env.SQ_BENCH_PORT ?? 18399)
const url = `http://127.0.0.1:${port}`

async function run(mode: FormatV3) {
  const model = join(
    directory!,
    mode === 'v31'
      ? 'sanquincena-gemma3-270m-v31-q8_0.gguf'
      : `sanquincena-gemma3-270m-v3-${mode}-q8_0.gguf`,
  )
  if (!existsSync(model)) throw new Error(model)
  const server = Bun.spawn(
    [
      join(root, '.llama-bin/llama-server'),
      '-m',
      model,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-np',
      '1',
      '-t',
      '4',
      '-c',
      '512',
      '--log-disable',
    ],
    { stderr: 'inherit', stdout: 'ignore' },
  )
  try {
    const until = Date.now() + 30000
    while (true) {
      const ready = await fetch(`${url}/health`).catch(() => null)
      if (server.exitCode !== null || Date.now() > until)
        throw new Error('llama-server unavailable')
      if (ready?.ok) break
      await Bun.sleep(100)
    }
    async function generate(input: string) {
      const prompt = `<bos><start_of_turn>user\n${systemPromptV3(mode)}\n\n${input}<end_of_turn>\n<start_of_turn>model\n`
      const start = performance.now()
      const response = await fetch(`${url}/completion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          temperature: 0,
          n_predict: 96,
          cache_prompt: true,
          stop: ['<end_of_turn>'],
        }),
      })
      if (!response.ok) throw new Error(await response.text())
      const answer = (await response.json()) as { content: string; tokens_predicted: number }
      return {
        prediction: answer.content.trim(),
        ms: performance.now() - start,
        tokens: answer.tokens_predicted,
      }
    }
    await generate('[CHAT] today=2026-12-11\nhola')
    const results = []
    for (const { id, input } of sample) {
      results.push({ id, ...(await generate(input)) })
      if (results.length % 100 === 0) console.error(mode, results.length, '/', sample.length)
    }
    const ms = results.map((r) => r.ms).sort((a, b) => a - b)
    const { scores, regressions } = evaluate(
      mode,
      sample,
      new Map(results.map((r) => [r.id, r.prediction])),
    )
    console.log(
      mode,
      JSON.stringify({
        n: ms.length,
        p50: ms[Math.floor(ms.length * 0.5)],
        p95: ms[Math.floor(ms.length * 0.95)],
        tokens: results.reduce((a, r) => a + r.tokens, 0) / ms.length,
        scores,
        regressions,
      }),
    )
    await Bun.write(
      join(directory!, `benchmark-${mode}-${ms.length}.jsonl`),
      `${results.map((r) => JSON.stringify(r)).join('\n')}\n`,
    )
  } finally {
    server.kill()
    await server.exited
  }
}

if (v31) await run('v31')
else if (baseline) await run('positional')
else {
  await run('compact')
  await run('positional')
}
