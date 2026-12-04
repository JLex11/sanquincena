import type { FinancialState } from './types';

export function setReceivableCollected(
  state: FinancialState,
  receivableId: string,
  collected: boolean,
  addToOperating: boolean,
): FinancialState {
  const target = state.receivables.find((receivable) => receivable.id === receivableId);
  if (!target || target.collected === collected) return state;
  const delta = collected
    ? (addToOperating ? target.amount : 0)
    : -(target.collectionCredit ?? 0);
  return {
    ...state,
    initialized: true,
    pockets: { ...state.pockets, operatingBalance: state.pockets.operatingBalance + delta },
    receivables: state.receivables.map((receivable) =>
      receivable.id === receivableId
        ? { ...receivable, collected, collectionCredit: collected ? delta : 0 }
        : receivable,
    ),
  };
}
