import { describe, expect, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import { canonical, GOLDEN_FILES, loadRepositoryModules, produceLedgerGoldens } from './support'

/**
 * caracterización · ledger
 *
 * The golden is generated from the immutable baseline (HEAD fe2e4c7). A failure
 * means the repo under optimization changed observable behaviour; fix the
 * change or, only if the change is intentional and approved, regenerate from a
 * clean checkout (never from this modified tree).
 */
describe('caracterización · ledger', () => {
  test('repo output matches the baseline golden', async () => {
    const modules = await loadRepositoryModules()
    const actual = canonical(produceLedgerGoldens(modules))
    const golden = readGolden(GOLDEN_FILES.ledger)
    assertMatchesGolden(actual, golden, 'ledger')
    expect(actual).toBeDefined()
  })
})
