import { describe, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import {
  canonical,
  GOLDEN_FILES,
  GOLDEN_PRODUCERS,
  loadBaselineModules,
  PROJECTION_GOLDEN_CASES,
  produceProjectionCase,
  splitProjectionCase,
} from './support'

/**
 * The v4 schema migrates the stored document (adds goals and bumps the
 * version). That change was approved, so the storage golden intentionally
 * diverges from the frozen baseline; every other golden still must match.
 */
const SCHEMA_MIGRATED_GOLDENS = new Set<string>([GOLDEN_FILES.storage])

/**
 * Proves that every committed golden really comes from the baseline snapshot.
 * If this fails, a golden was regenerated from the wrong tree: regenerate it
 * from /tmp/opencode/sanquincena-baseline before trusting any diff.
 */
describe('goldens provienen del snapshot congelado', () => {
  for (const item of PROJECTION_GOLDEN_CASES) {
    test(`proyección ${item.key} se reproduce desde el baseline`, async () => {
      const modules = await loadBaselineModules()
      const payload = canonical(produceProjectionCase(modules, item.key))
      for (const chunk of splitProjectionCase(payload)) {
        const golden = readGolden(chunk.file)
        assertMatchesGolden(chunk.payload, golden, chunk.file)
      }
    })
  }

  for (const producer of GOLDEN_PRODUCERS) {
    if (SCHEMA_MIGRATED_GOLDENS.has(producer.file)) continue
    test(`${producer.file} se reproduce desde el baseline`, async () => {
      const modules = await loadBaselineModules()
      const actual = canonical(producer.produce(modules))
      const golden = readGolden(producer.file)
      assertMatchesGolden(actual, golden, producer.file)
    })
  }
})
