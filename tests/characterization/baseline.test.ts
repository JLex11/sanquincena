import { describe, test } from 'bun:test'
import { assertMatchesGolden, readGolden } from './golden'
import {
  baselineSnapshotExists,
  canonical,
  GOLDEN_FILES,
  GOLDEN_PRODUCERS,
  loadBaselineModules,
  PROJECTION_GOLDEN_CASES,
  produceProjectionCase,
  splitProjectionCase,
} from './support'

/**
 * Approved divergences from the frozen baseline:
 * - storage: the v4 schema adds goals and bumps the version.
 * - receipt: bank profiles now identify Nequi captures, so their confidence
 *   rises and the identity key uses the issuer instead of "generic".
 * - chat: the query lane no longer attaches movementKind to non-movement
 *   kinds (debts/balance/...) and an explicit future-dated registration no
 *   longer promotes a mark_paid candidate (registro-futuro).
 * - inbox: observations carry `accountLast4Provenance` (credit/debit/account/
 *   masked) so only an own-account ending may identify a pocket; the golden
 *   was regenerated from the baseline snapshot plus that provenance patch.
 * Every other golden still must match.
 */
const APPROVED_DIVERGENT_GOLDENS = new Set<string>([
  GOLDEN_FILES.storage,
  GOLDEN_FILES.receipt,
  GOLDEN_FILES.chat,
  GOLDEN_FILES.inbox,
])

/**
 * Proves that every committed golden really comes from the baseline snapshot.
 * If this fails, a golden was regenerated from the wrong tree: regenerate it
 * from the snapshot at BASELINE_COMMIT before trusting any diff.
 *
 * The snapshot lives outside the repo (/tmp), so on a fresh clone these tests
 * are skipped instead of failing with a module-not-found error. Recreate it
 * with `git archive 79dac72` (see README) to run them.
 */
const suite = baselineSnapshotExists() ? describe : describe.skip
suite('goldens provienen del snapshot congelado', () => {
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
    if (APPROVED_DIVERGENT_GOLDENS.has(producer.file)) continue
    test(`${producer.file} se reproduce desde el baseline`, async () => {
      const modules = await loadBaselineModules()
      const actual = canonical(producer.produce(modules))
      const golden = readGolden(producer.file)
      assertMatchesGolden(actual, golden, producer.file)
    })
  }
})
