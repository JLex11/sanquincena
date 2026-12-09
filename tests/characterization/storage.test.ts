import { describe, expect, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import { canonical, GOLDEN_FILES, loadRepositoryModules, produceStorageGoldens } from './support'

/**
 * caracterización · storage/repository
 *
 * The golden was re-baselined for the v4 schema (goals) in cafc21e, so it is
 * an approved divergence from the v3 baseline snapshot — see baseline.test.ts.
 * A failure means the repo changed observable storage behaviour; fix the
 * change or, only if it is intentional and approved, regenerate from a clean
 * checkout of the new contract (never from this modified tree).
 */
describe('caracterización · storage/repository', () => {
  test('repo output matches the baseline golden', async () => {
    const modules = await loadRepositoryModules()
    const actual = canonical(produceStorageGoldens(modules))
    const golden = readGolden(GOLDEN_FILES.storage)
    assertMatchesGolden(actual, golden, 'storage')
    expect(actual).toBeDefined()
  })
})
