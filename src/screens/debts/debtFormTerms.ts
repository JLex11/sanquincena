import type { CardPaymentStrategy, Debt, DebtKind } from '../../domain/types'

export function cardStrategyForSave(strategy: CardPaymentStrategy, existing?: Debt) {
  // Legacy cards implicitly use fixed payments. Writing a new strategy blocks undo in the store.
  return existing?.kind === 'credit_card' &&
    existing.paymentStrategy === undefined &&
    strategy === 'fixed'
    ? {}
    : { paymentStrategy: strategy }
}

export function ratePercentText(rate?: number): string {
  return rate === undefined ? '' : String(Number((rate * 100).toFixed(10)))
}

export function debtFormRate(text: string, original?: number): number | null {
  // Editing unrelated fields must not change the stored terms or invalidate payment reversals.
  if (original !== undefined && text === ratePercentText(original)) return original
  const value = text.trim().replace(',', '.')
  if (!value) return 0
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null
  const percent = Number(value)
  return percent <= 1000 ? percent / 100 : null
}

export function debtFormDays(
  kind: DebtKind,
  payment: string,
  cutoff: string,
  previousCutoff?: number,
) {
  const day = (text: string) =>
    /^\d{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= 31 ? Number(text) : null
  const paymentDay = day(payment)
  // Backups require a cutoff for every debt. Only cards use it for billing.
  const cutoffDay = kind === 'credit_card' ? day(cutoff) : (previousCutoff ?? paymentDay)
  return { paymentDay, cutoffDay }
}
