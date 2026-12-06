import { describe, expect, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import {
  canonical,
  loadRepositoryModules,
  PROJECTION_GOLDEN_CASES,
  produceProjectionCase,
  splitProjectionCase,
} from './support'

/**
 * projectCashFlow characterization. The goldens are generated from the
 * immutable baseline (HEAD fe2e4c7); a failure means observable projection
 * behaviour changed in the repo under optimization.
 *
 * Each case is compared as a summary (points, floor breaches, totals) plus
 * fixed-size event chunks so no single golden exceeds Biome's 1 MiB limit.
 */
describe('caracterización · projectCashFlow', () => {
  test('repo output matches every baseline projection golden', async () => {
    const modules = await loadRepositoryModules()
    for (const item of PROJECTION_GOLDEN_CASES) {
      const payload = canonical(produceProjectionCase(modules, item.key))
      for (const chunk of splitProjectionCase(payload)) {
        const golden = readGolden(chunk.file)
        assertMatchesGolden(chunk.payload, golden, chunk.file)
      }
    }
    expect(PROJECTION_GOLDEN_CASES.length).toBe(5)
  })
})
