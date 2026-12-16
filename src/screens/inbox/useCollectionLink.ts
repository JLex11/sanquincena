import { useState } from 'react'
import { isCompleteSplit, suggestSplit } from '../../domain/collectionSplit'
import type { TransactionObservation } from '../../domain/inbox/types'
import { normalizeDebtorKey, receivableRemainingAmount } from '../../domain/receivable'
import type { Receivable } from '../../domain/types'
import { availableCollectionLinks } from '../../state/availableCollectionLinks'
import { useFinancialState } from '../../state/financialSelectors'
import { type CollectionChoice, collectionDecision } from './collectionDecision'
import type { ReceivableLinkPickerProps } from './ReceivableLinkPicker'

export function useCollectionLink(
  pendingReceivables: readonly Receivable[],
  observation: TransactionObservation | undefined,
  amount: number,
  date: string,
  enabled: boolean,
  sourceId?: string | null,
  learnedParty?: string,
) {
  const state = useFinancialState()
  const [dismissed, setDismissed] = useState<string>()
  const [choice, setChoice] = useState<CollectionChoice>()
  const { scope, current, suggestedDebtorKey, needsChoice } = collectionDecision(
    pendingReceivables,
    observation,
    amount,
    date,
    enabled,
    sourceId,
    choice,
    learnedParty,
  )
  const group = (key: string) =>
    pendingReceivables.filter((row) => normalizeDebtorKey(row.debtor) === key)
  const rows = current?.key ? group(current.key) : []
  const split = current?.split
  const linkedApplied = split?.allocations.reduce((sum, row) => sum + row.amount, 0) ?? 0
  const pickerProps: ReceivableLinkPickerProps = {
    pendingReceivables,
    amount,
    split,
    suggestedDebtorKey,
    needsChoice,
    selectedDebtorKey: current?.key,
    onSelect: (key) =>
      setChoice(key ? { scope, key, split: suggestSplit(group(key), amount) } : { scope }),
    onSplit: (value) => current && setChoice({ ...current, split: value }),
  }
  return {
    pickerProps,
    linkedReceivable: rows[0],
    linkedApplied,
    linkedRemainingAfter: Math.max(
      0,
      rows.reduce((sum, row) => sum + receivableRemainingAmount(row), 0) - linkedApplied,
    ),
    split,
    invalidSplit: !!current?.key && !isCompleteSplit(rows, amount, split),
    links:
      enabled && !current?.key && dismissed !== scope
        ? availableCollectionLinks(state, amount, date, observation)
        : [],
    dismissLinks: () => setDismissed(scope),
  }
}
