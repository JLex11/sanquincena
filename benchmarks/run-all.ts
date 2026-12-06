/**
 * Benchmark orchestrator.
 *
 * Default run: executes the frozen reference suite (baseline snapshot) and every
 * track file that exists (`benchmarks/track-a.ts`, `track-b.ts`, `track-c.ts`) as
 * a subprocess, then writes `benchmarks/results/<fecha>.json`.
 *
 * Flags:
 *   --reference, --reference-only  run only the frozen reference suite
 *   --no-reference                 skip the reference suite
 *   --no-tracks                    skip track subprocesses
 *   --out <path>                   output JSON path
 *   --date <YYYY-MM-DD>            result filename date (default: today)
 */
import { existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { buildMetadata, formatTable, runReferenceSuite, type SuiteResult, writeOutput } from './lib'

const BENCH_DIR = import.meta.dir
const REPO_ROOT = dirname(BENCH_DIR)

interface TrackRun {
  file: string
  status: 'missing' | 'ok' | 'failed'
  exitCode: number | null
  durationMs: number
  stdout: string
  stderr: string
}

function readFlag(args: readonly string[], name: string): boolean {
  return args.includes(name)
}

function readOption(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name)
  if (index === -1) return undefined
  return args[index + 1]
}

function tail(value: string, max = 20_000): string {
  return value.length <= max ? value : value.slice(value.length - max)
}

async function runTrack(file: string): Promise<TrackRun> {
  const absolute = join(BENCH_DIR, file)
  if (!existsSync(absolute)) {
    return { file, status: 'missing', exitCode: null, durationMs: 0, stdout: '', stderr: '' }
  }
  const start = performance.now()
  try {
    const proc = Bun.spawn({
      cmd: ['bun', absolute],
      cwd: REPO_ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return {
      file,
      status: exitCode === 0 ? 'ok' : 'failed',
      exitCode,
      durationMs: Math.round(performance.now() - start),
      stdout: tail(stdout),
      stderr: tail(stderr),
    }
  } catch (error) {
    return {
      file,
      status: 'failed',
      exitCode: null,
      durationMs: Math.round(performance.now() - start),
      stdout: '',
      stderr: String(error),
    }
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2)
  const referenceOnly = readFlag(args, '--reference') || readFlag(args, '--reference-only')
  const skipReference = readFlag(args, '--no-reference')
  const skipTracks = readFlag(args, '--no-tracks')
  const metadata = buildMetadata()
  const date = readOption(args, '--date') ?? metadata.generatedAtISO.slice(0, 10)

  let reference: SuiteResult | null = null
  if (!skipReference) {
    reference = await runReferenceSuite()
    console.log(`\n## Reference suite (baseline snapshot)\n`)
    console.log(formatTable(reference))
  }

  const tracks: TrackRun[] = []
  if (!referenceOnly && !skipTracks) {
    for (const file of ['track-a.ts', 'track-b.ts', 'track-c.ts']) {
      const run = await runTrack(file)
      tracks.push(run)
      const label = run.status === 'missing' ? 'ausente' : run.status
      console.log(`\n## ${file}: ${label} (${run.durationMs} ms)`)
      if (run.stdout.trim() !== '') console.log(run.stdout.trimEnd())
      if (run.stderr.trim() !== '') console.error(run.stderr.trimEnd())
    }
  }

  const outPath = readOption(args, '--out') ?? join(BENCH_DIR, 'results', `${date}.json`)
  const payload = {
    schemaVersion: 1,
    metadata,
    measurement: {
      harness: 'benchmarks/lib.ts timeIt',
      warmup: 5,
      iterations: 30,
      statistic: 'median (p95/min/max kept)',
    },
    notes: [
      'Reference numbers come from the immutable snapshot (fe2e4c7), never from the repo under optimization.',
      'Fixtures are frozen in benchmarks/fixtures.ts: sample, 67-rule/802-entry/300-snapshot stress (256 793 JSON bytes) and 80-rule/400-exception variant.',
      'Medians are desktop figures (Bun + Linux x64). They will differ from PERFORMANCE_PLAN §1.1 where the frozen generator differs from the original one-off fixture and across machines/load.',
      'Device (Perfetto) baselines are intentionally pending; see benchmarks/README.md.',
    ],
    reference,
    tracks,
  }
  await writeOutput(outPath, payload)
  console.log(`\nResultados escritos en ${relative(REPO_ROOT, outPath) || outPath}`)

  const failures = tracks.filter((track) => track.status === 'failed')
  return failures.length === 0 ? 0 : 1
}

const code = await main()
process.exit(code)
