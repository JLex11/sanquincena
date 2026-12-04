import { describe, expect, test } from 'bun:test';
import { createEmptyFinancialState } from '../backup';
import { reconcileRealBalanceToday } from '../reconciliation';

describe('reconcileRealBalanceToday', () => {
  test('updates operatingBalance, sets initialized: true, anchorDateISO, and lastReconciledAt', () => {
    const base = createEmptyFinancialState('2026-01-01');
    const updated = reconcileRealBalanceToday(
      base,
      { operatingBalance: 1_450_000 },
      '2026-03-15',
    );

    expect(updated).not.toBe(base);
    expect(base.initialized).toBe(false);
    expect(updated.initialized).toBe(true);
    expect(updated.anchorDateISO).toBe('2026-03-15');
    expect(updated.pockets.operatingBalance).toBe(1_450_000);
    expect(typeof updated.lastReconciledAt).toBe('string');
  });

  test('computes operatingBalance from totalOperatingAdjustment minus remuneratedBalance', () => {
    const base = createEmptyFinancialState('2026-03-15');
    base.pockets.remuneratedBalance = 3_000_000;
    const updated = reconcileRealBalanceToday(
      base,
      { totalOperatingAdjustment: 4_250_000 },
      '2026-03-15',
    );

    expect(updated.pockets.remuneratedBalance).toBe(3_000_000);
    expect(updated.pockets.operatingBalance).toBe(1_250_000);
  });

  test('accepts zero balances and negative overdraft, and throws on non-finite input', () => {
    const base = createEmptyFinancialState('2026-03-15');
    base.pockets.operatingBalance = 500_000;

    const zeroed = reconcileRealBalanceToday(
      base,
      { operatingBalance: 0, remuneratedBalance: 0 },
      '2026-03-15',
    );
    expect(zeroed.pockets.operatingBalance).toBe(0);
    expect(zeroed.pockets.remuneratedBalance).toBe(0);

    const overdraft = reconcileRealBalanceToday(
      base,
      { operatingBalance: -150_000 },
      '2026-03-15',
    );
    expect(overdraft.pockets.operatingBalance).toBe(-150_000);

    expect(() =>
      reconcileRealBalanceToday(base, { operatingBalance: Number.NaN }, '2026-03-15'),
    ).toThrow(RangeError);
  });
});
