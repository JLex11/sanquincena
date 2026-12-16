import { useMemo } from 'react'
import type { FieldQuickAction } from '../../components/ui'
import { partyNames } from '../../domain/debtParties'
import { normalizeDebtorKey } from '../../domain/receivable'
import type { FinancialState } from '../../domain/types'

export function usePartyActions(
  { debts, receivables }: FinancialState,
  value: string,
  choose: (name: string) => void,
): FieldQuickAction[] {
  const names = useMemo(() => partyNames({ debts, receivables }), [debts, receivables])
  const current = normalizeDebtorKey(value)
  return names
    .filter((name) => normalizeDebtorKey(name) !== current)
    .map((name) => ({ label: name, onPress: () => choose(name) }))
}
