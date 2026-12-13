import type { FinancialState, OccurrenceException } from './types'

/** A first installment freezes the total, even if the recurring rule changes. */
export function occurrenceTerms(
  originalDateISO: string,
  amount: number,
  exception: OccurrenceException | undefined,
  snapshot: NonNullable<FinancialState['paidOccurrenceSnapshots']>[string] | undefined,
  partial: boolean,
) {
  const scheduledDateISO =
    (partial ? snapshot?.remainingExpectedDateISO : undefined) ??
    snapshot?.scheduledDateISO ??
    exception?.overrideDateISO ??
    originalDateISO
  const effectiveAmount =
    snapshot?.expectedAmount !== undefined
      ? Math.abs(snapshot.expectedAmount)
      : exception?.overrideAmount !== undefined && Number.isFinite(exception.overrideAmount)
        ? exception.overrideAmount
        : amount
  return { scheduledDateISO, effectiveAmount }
}
