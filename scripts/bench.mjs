#!/usr/bin/env bun
/**
 * Wrapper so the orchestrator can later add `"bench": "bun scripts/bench.mjs"`
 * to package.json without touching this track's files.
 *
 *   bun scripts/bench.mjs                 # reference + tracks
 *   bun scripts/bench.mjs --reference     # frozen baseline only
 *   bun scripts/bench.mjs --out benchmarks/after.json
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = dirname(here)
const result = spawnSync(
  'bun',
  [join(repoRoot, 'benchmarks/run-all.ts'), ...process.argv.slice(2)],
  {
    cwd: repoRoot,
    stdio: 'inherit',
  },
)
process.exit(result.status ?? 1)
