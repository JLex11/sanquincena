/**
 * Converts an effective annual rate (E.A., decimal e.g. 0.11 for 11%)
 * into the equivalent daily compound rate over a 365-day year.
 */
export function eaToDailyRate(rateEA: number): number {
  if (!Number.isFinite(rateEA) || rateEA <= 0) {
    return 0;
  }
  return (1 + rateEA) ** (1 / 365) - 1;
}

/**
 * Converts an effective annual rate (E.A., decimal e.g. 0.24 for 24%)
 * into the equivalent monthly compound rate over 12 months.
 */
export function eaToMonthlyRate(rateEA: number): number {
  if (!Number.isFinite(rateEA) || rateEA <= 0) {
    return 0;
  }
  return (1 + rateEA) ** (1 / 12) - 1;
}
