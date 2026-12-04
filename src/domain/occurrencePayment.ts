import type { FinancialState, TimelineEvent } from './types';

/** Changes the cash balance only for payments recorded since reconciliation. */
export function setOccurrencePaid(
  state: FinancialState,
  key: string,
  paid: boolean,
  event?: TimelineEvent,
  affectBalance = true,
): FinancialState {
  const wasPaid = state.paidOccurrenceKeys[key] === true;
  if (paid === wasPaid) return state;
  if (paid && (!event || event.source !== 'rule' || event.skipped)) return state;

  const paidOccurrenceKeys = { ...state.paidOccurrenceKeys };
  const paidOccurrenceAdjustments = { ...state.paidOccurrenceAdjustments };
  const paidOccurrenceSnapshots = { ...state.paidOccurrenceSnapshots };
  let adjustment = 0;
  let pocketId: 'operating' | 'remunerated' = 'operating';
  if (paid && event) {
    paidOccurrenceKeys[key] = true;
    adjustment = affectBalance ? event.amount : 0;
    pocketId = event.pocketId;
    paidOccurrenceAdjustments[key] = { pocketId, amount: adjustment };
    paidOccurrenceSnapshots[key] = {
      title: event.title,
      category: event.category,
      kind: event.kind === 'income' ? 'income' : 'expense',
      amount: event.amount,
      pocketId: event.pocketId,
      scheduledDateISO: event.scheduledDateISO,
    };
  } else {
    delete paidOccurrenceKeys[key];
    const recorded = paidOccurrenceAdjustments[key];
    if (recorded) {
      adjustment = -recorded.amount;
      pocketId = recorded.pocketId;
    }
    delete paidOccurrenceAdjustments[key];
    delete paidOccurrenceSnapshots[key];
  }
  return {
    ...state,
    paidOccurrenceKeys,
    paidOccurrenceAdjustments,
    paidOccurrenceSnapshots,
    pockets: {
      ...state.pockets,
      ...(pocketId === 'operating'
        ? { operatingBalance: state.pockets.operatingBalance + adjustment }
        : { remuneratedBalance: state.pockets.remuneratedBalance + adjustment }),
    },
  };
}
