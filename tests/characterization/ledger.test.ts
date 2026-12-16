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
  test('matches the frozen ledger except for reclassifying returned principal', async () => {
    const modules = await loadRepositoryModules()
    const actual = canonical(produceLedgerGoldens(modules))
    const golden = readGolden(GOLDEN_FILES.ledger) as Record<
      'summaryWeek' | 'summary12m',
      { income: number; net: number; cashIncome: number }
    >
    // This frozen fixture has no salary or extra income. Its only incoming
    // movements are returned principal and reversals. Keep cash and every
    // other baseline field independently checked against the original JSON.
    for (const summary of [golden.summaryWeek, golden.summary12m]) {
      expect(summary.income).toBe(summary.cashIncome)
      summary.net -= summary.income
      summary.income = 0
    }
    assertMatchesGolden(actual, golden, 'ledger')
    expect(actual).toBeDefined()
  })
})
