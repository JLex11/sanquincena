import { useSyncExternalStore } from 'react'
import { SelectField } from '../../components/ui'
import { partyNames } from '../../domain/debtParties'
import type { TransactionObservation } from '../../domain/inbox/types'
import { normalizeDebtorKey } from '../../domain/receivable'
import { hapticSelection } from '../../native/haptics'
import { useFinancialState } from '../../state/financialSelectors'
import { externalAccount, rememberedParty } from '../../state/transferAssociations'
import { correctTransfer, subscribeTransfers } from '../../state/transferMemory'

export function useTransferAssociation(obs?: TransactionObservation) {
  const state = useFinancialState()
  const account = externalAccount(state, obs)
  const party = useSyncExternalStore(subscribeTransfers, () => rememberedParty(state, obs))
  if (!account || !party) return { party: undefined, association: null }
  const options = partyNames(state).map((name) => ({
    label: name,
    value: normalizeDebtorKey(name),
  }))
  return {
    party,
    association: (
      <SelectField
        key={account}
        label={`Cuenta •••• ${account.slice(-4)}`}
        accessibilityLabel={`Cambiar asociación de la cuenta terminada en ${account.slice(-4)}`}
        value={normalizeDebtorKey(party)}
        options={[...options, { label: 'Olvidar asociación', value: '' }]}
        onChange={(value) => {
          if (value === normalizeDebtorKey(party)) return
          hapticSelection()
          correctTransfer(account, options.find((o) => o.value === value)?.label)
        }}
      />
    ),
  }
}
