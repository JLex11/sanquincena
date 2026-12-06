/**
 * Regenerates every characterization golden FROM THE IMMUTABLE BASELINE.
 *
 *   bun tests/characterization/generate-goldens.ts
 *
 * Never run this against the repo under optimization: it would freeze the
 * current behaviour, including the regression you are trying to catch.
 */
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  canonical,
  GOLDEN_PRODUCERS,
  loadBaselineModules,
  PROJECTION_GOLDEN_CASES,
  produceProjectionCase,
  splitProjectionCase,
} from './support'

const here = import.meta.dir
const repoRoot = dirname(dirname(here))
const goldensDir = join(here, 'goldens')

await mkdir(goldensDir, { recursive: true })
const modules = await loadBaselineModules()
const files: string[] = []

for (const item of PROJECTION_GOLDEN_CASES) {
  const payload = canonical(produceProjectionCase(modules, item.key))
  for (const chunk of splitProjectionCase(payload)) {
    await Bun.write(join(goldensDir, chunk.file), JSON.stringify(chunk.payload))
    files.push(chunk.file)
    console.log(`${chunk.file.padEnd(34)}escrito`)
  }
}

for (const producer of GOLDEN_PRODUCERS) {
  const payload = canonical(producer.produce(modules))
  await Bun.write(join(goldensDir, producer.file), JSON.stringify(payload))
  files.push(producer.file)
  console.log(`${producer.file.padEnd(30)}escrito`)
}

const meta = {
  generatedFrom: modules.root,
  source: modules.source,
  todayISO: '2026-12-05',
  files,
}
await Bun.write(join(goldensDir, '_meta.json'), `${JSON.stringify(meta, null, 2)}\n`)

// Goldens must also satisfy the repo's Biome gate. Use the local formatter so a
// regeneration never leaves the tree dirty.
const biome = join(repoRoot, 'node_modules', '.bin', 'biome')
const proc = Bun.spawnSync({
  cmd: [biome, 'format', '--write', goldensDir],
  cwd: repoRoot,
  stdout: 'inherit',
  stderr: 'inherit',
})
if (proc.exitCode !== 0) {
  console.warn(
    'Aviso: Biome no pudo formatear los goldens; ejecuta bunx biome format --write tests/characterization/goldens',
  )
}
console.log(`\nGoldens regenerados desde ${modules.root}`)
