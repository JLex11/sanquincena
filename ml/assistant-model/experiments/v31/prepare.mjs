import { join } from 'node:path'
import { compactPrompt } from '../../../../src/domain/localModel/compactPrompt'
import { systemPromptV3 } from '../../../../src/domain/localModel/v3'

const out = process.argv[2]
if (!out) throw Error('Usage: bun prepare.mjs <output-directory>')
const all = (await Bun.file(join(import.meta.dir, '../../data/v31/v31-eval.jsonl')).text())
  .trim()
  .split('\n')
  .map(JSON.parse)
const sample = ['INBOX', 'RECEIPT'].flatMap((task) => {
  const rows = all.filter((x) => x.task === task)
  return [
    ...rows.filter((x) => x.expected.merchant).slice(0, 20),
    ...rows.filter((x) => !x.expected.merchant).slice(0, 2),
  ]
})
for (const id of ['v3-regression-merchant', 'v3-regression-uber', 'chat-186', 'v3-chat-2025'])
  sample.push(all.find((x) => x.id === id))
sample.push(...all.filter((x) => x.task === 'CHAT').slice(0, 12))
if (all.length !== 905 || sample.length !== 60 || new Set(sample.map((x) => x.id)).size !== 60)
  throw Error('Evaluation set changed')
const lines = (rows) =>
  `${rows
    .map((x) => {
      if (x.input.includes('\t')) throw Error(`Unexpected tab in ${x.id}`)
      return compactPrompt(x.task, x.input).replaceAll('\n', '\t')
    })
    .join('\n')}\n`
for (const [name, content] of Object.entries({
  'v31.prompt': systemPromptV3('v31'),
  'rows.json': JSON.stringify(sample),
  cases: lines(sample),
  pcinput0: lines(all.slice(0, 453)),
  pcinput1: lines(all.slice(453)),
}))
  await Bun.write(join(out, name), content)
