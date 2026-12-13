import { describe, expect, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import { canonical, GOLDEN_FILES, loadRepositoryModules, produceChatGoldens } from './support'

/**
 * caracterización · chat (parse + interpret)
 *
 * The chat golden includes the contract updates documented in README.md. A failure
 * means the repo under optimization changed observable behaviour; fix the
 * change or, only if the change is intentional and approved, regenerate from a
 * clean checkout (never from this modified tree).
 */
describe('caracterización · chat (parse + interpret)', () => {
  test('repo output matches the baseline golden', async () => {
    const modules = await loadRepositoryModules()
    const actual = canonical(produceChatGoldens(modules))
    const golden = readGolden(GOLDEN_FILES.chat)
    assertMatchesGolden(actual, golden, 'chat')
    expect(actual).toBeDefined()
  })
})
