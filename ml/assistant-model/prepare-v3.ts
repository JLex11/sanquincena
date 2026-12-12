import { deepStrictEqual } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeV3, encodeV3, systemPromptV3 } from '../../src/domain/localModel/v3'
import { buildV3Samples } from './build-dataset'
import { buildV31Examples } from './examples-v31'
import { toChatML } from './schema'

const v31 = process.argv.includes('--v31')
const version = v31 ? 'v31' : 'v3'
const formats = v31 ? (['v31'] as const) : (['compact', 'positional'] as const)
const directory = join(import.meta.dir, 'data', version)
mkdirSync(directory, { recursive: true })
const samples = buildV3Samples()
if (v31) {
  const extra = buildV31Examples()
  samples.train.push(...extra.train.map(toChatML))
  samples.eval.push(...extra.eval.map(toChatML))
}
const files = []
if (v31) files.push(join(import.meta.dir, 'export-v31.py'))
for (const format of formats) {
  for (const split of ['train', 'eval'] as const) {
    const rows = samples[split].map(({ messages, meta }) => {
      const output = JSON.parse(messages[2]!.content)
      const raw = encodeV3(meta.task, format, output)
      deepStrictEqual(decodeV3(meta.task, format, raw), output, meta.id)
      return JSON.stringify({
        id: meta.id,
        task: meta.task,
        input: messages[1]!.content,
        output: raw,
        ...(split === 'eval' ? { expected: output } : {}),
      })
    })
    const file = join(directory, `${format}-${split}.jsonl`)
    writeFileSync(file, `${rows.join('\n')}\n`)
    files.push(file)
    console.log(format, split, rows.length)
  }
}
const prompts = join(directory, 'prompts.json')
writeFileSync(
  prompts,
  JSON.stringify(Object.fromEntries(formats.map((f) => [f, systemPromptV3(f)]))),
)
const archive = join(directory, `sanquincena-${version}.zip`)
// Create a fresh archive so a previous run cannot leave extra files in the upload.
writeFileSync(
  archive,
  execFileSync('zip', ['-j', '-q', '-', join(import.meta.dir, 'train-v3.py'), prompts, ...files], {
    maxBuffer: 16 * 1024 * 1024,
  }),
)
console.log(archive)
