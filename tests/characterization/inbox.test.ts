import { describe, expect, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import { canonical, GOLDEN_FILES, loadRepositoryModules, produceInboxGoldens } from './support'

/**
 * caracterización · inbox
 *
 * The golden is generated from the immutable baseline (HEAD fe2e4c7). A failure
 * means the repo under optimization changed observable behaviour; fix the
 * change or, only if the change is intentional and approved, regenerate from a
 * clean checkout (never from this modified tree).
 */
describe('caracterización · inbox', () => {
  test('repo output matches the baseline golden', async () => {
    const modules = await loadRepositoryModules()
    const actual = canonical(produceInboxGoldens(modules))
    const golden = readGolden(GOLDEN_FILES.inbox)
    assertMatchesGolden(actual, golden, 'inbox')
    expect(actual).toBeDefined()
  })
})
