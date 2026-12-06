import { describe, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import {
  canonical,
  GOLDEN_PRODUCERS,
  loadBaselineModules,
  PROJECTION_GOLDEN_CASES,
  produceProjectionCase,
  splitProjectionCase,
} from './support'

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
    test(`${producer.file} se reproduce desde el baseline`, async () => {
      const modules = await loadBaselineModules()
      const actual = canonical(producer.produce(modules))
      const golden = readGolden(producer.file)
      assertMatchesGolden(actual, golden, producer.file)
    })
  }
})
