import { debtGroupForEntry, debtGroupPayments } from '../../domain/debtGroup'
import { type BankReceipt, bankDebtReversed } from '../../domain/inbox/bankResolution'
import type { FinancialState } from '../../domain/types'
import type { RootStackParamList } from '../../navigation/types'

export function debtSplitReceipt(
  state: FinancialState,
  receipt?: BankReceipt,
): { title: string; params: RootStackParamList['RepartoDeudaSheet'] } | undefined {
  if (!receipt) return
  if (receipt.kind === 'existing' && receipt.direction === 'expense') {
    if (
      !Array.isArray(receipt.entryIds) ||
      receipt.entryIds.length < 2 ||
      bankDebtReversed(state, receipt)
    )
      return
    return {
      title: `${receipt.entryIds.length} pagos vinculados`,
      params: { linkedEntryIds: receipt.entryIds },
    }
  }
  if (receipt.kind !== 'debt') return
  const groupId = debtGroupForEntry(state, receipt.entryId)
  if (!groupId) return
  const parts = debtGroupPayments(state, groupId)
  if (!parts.length) return
  return {
    title: parts.length === 1 ? 'Pago de una deuda' : `Pago de ${parts.length} deudas`,
    params: { groupId },
  }
}
