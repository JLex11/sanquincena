import { daysBetweenISO } from './format'
import { appendLedgerEntry, ledgerPrimaryPocketId } from './ledger'
import { applyPocketDeltas, getPocket, pocketBalancesMap, sumPocketDeltas } from './pockets'
import type { FinancialState, PocketDeltas, PocketId, ReconcileBalanceInput } from './types'

function normalizeCopInt(value: number): number {
  const rounded = Math.round(value)
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded
}

export function reconcileRealBalanceToday(
  state: FinancialState,
  adjustment: ReconcileBalanceInput,
  todayISO: string,
): FinancialState {
  daysBetweenISO(todayISO, todayISO)
  if (
    state.anchorDateISO > todayISO ||
    (state.cashAccruedThroughISO !== undefined && state.cashAccruedThroughISO > todayISO)
  ) {
    throw new RangeError('La fecha del dispositivo es anterior a la fecha del saldo guardado.')
  }

  const current = pocketBalancesMap(state)
  const target: Record<PocketId, number> = { ...current }
  const reconciled = new Set<PocketId>()

  if (adjustment.pocketBalances !== undefined) {
    for (const [pocketId, value] of Object.entries(adjustment.pocketBalances)) {
      const pocket = getPocket(state, pocketId)
      if (!pocket) {
        throw new RangeError(`El bolsillo "${pocketId}" no existe.`)
      }
      if (pocket.archived === true) {
        throw new RangeError('No puedes reconciliar un bolsillo archivado.')
      }
      if (!Number.isFinite(value)) {
        throw new RangeError('El saldo del bolsillo debe ser un número finito.')
      }
      target[pocketId] = normalizeCopInt(value)
      reconciled.add(pocketId)
    }
  }

  if (adjustment.totalBalance !== undefined) {
    if (!Number.isFinite(adjustment.totalBalance)) {
      throw new RangeError('El saldo total real debe ser un número finito.')
    }
    let others = 0
    for (const pocket of state.pockets) {
      if (pocket.id === 'operating' || pocket.archived === true) continue
      others += target[pocket.id] ?? pocket.balance
    }
    target.operating = normalizeCopInt(adjustment.totalBalance) - others
    reconciled.add('operating')
  }

  const deltas: PocketDeltas = {}
  for (const pocket of state.pockets) {
    const nextBalance = target[pocket.id] ?? pocket.balance
    const delta = nextBalance - pocket.balance
    if (delta !== 0) deltas[pocket.id] = delta
  }

  const operatingReconciled = reconciled.has('operating')
  const paymentOrigins = new Map<string, string>()
  for (const entry of state.ledger ?? []) {
    if (entry.kind === 'debt_payment' && entry.sourceRecordId && entry.sourceId) {
      paymentOrigins.set(
        JSON.stringify([entry.sourceId, entry.sourceRecordId]),
        ledgerPrimaryPocketId(entry) ?? 'operating',
      )
    }
  }
  const next: FinancialState = {
    ...state,
    initialized: true,
    anchorDateISO: todayISO,
    pendingSinceISO: state.pendingSinceISO ?? state.anchorDateISO,
    cashAccruedThroughISO: todayISO,
    lastReconciledAt: new Date().toISOString(),
    paidOccurrenceAdjustments: Object.fromEntries(
      Object.entries(state.paidOccurrenceAdjustments ?? {}).filter(
        ([, entry]) => !reconciled.has(entry.pocketId),
      ),
    ),
    // Partial installments sitting in a reconciled pocket are now part of the
    // real balance: flag them so reversing one later does not touch the pocket.
    ...(state.paidOccurrencePartials !== undefined
      ? {
          paidOccurrencePartials: Object.fromEntries(
            Object.entries(state.paidOccurrencePartials).map(([key, partials]) => [
              key,
              partials.map((partial) =>
                partial.cashAffected && reconciled.has(partial.pocketId)
                  ? { ...partial, cashAffected: false }
                  : partial,
              ),
            ]),
          ),
        }
      : {}),
    receivables: state.receivables.map((receivable) => {
      const nextCollections = receivable.collections?.map((entry) =>
        entry.cashAffected && reconciled.has(entry.pocketId)
          ? { ...entry, cashAffected: false }
          : entry,
      )
      const collectionsChanged =
        nextCollections?.some((entry, index) => entry !== receivable.collections?.[index]) ?? false
      const resetCollection = operatingReconciled && receivable.collectionCredit !== undefined
      const resetDisbursement = operatingReconciled && receivable.disbursementDebit !== undefined
      if (!resetCollection && !resetDisbursement && !collectionsChanged) return receivable
      return {
        ...receivable,
        ...(resetCollection ? { collectionCredit: 0 } : {}),
        ...(resetDisbursement ? { disbursementDebit: 0 } : {}),
        ...(collectionsChanged ? { collections: nextCollections } : {}),
      }
    }),
    debts: state.debts.map((debt) => ({
      ...debt,
      scheduleStartDateISO: debt.scheduleStartDateISO ?? state.anchorDateISO,
      ...(debt.payments
        ? {
            payments: debt.payments.map((payment) =>
              reconciled.has(
                paymentOrigins.get(JSON.stringify([debt.id, payment.id])) ?? 'operating',
              )
                ? { ...payment, cashDebited: false }
                : payment,
            ),
          }
        : {}),
    })),
    pockets: applyPocketDeltas(state.pockets, deltas),
  }

  if (Object.keys(deltas).length === 0) return next

  return appendLedgerEntry(next, {
    kind: 'balance_adjustment',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: sumPocketDeltas(deltas),
    pocketDeltas: deltas,
    cashAffected: true,
    title: 'Ajuste de saldo real',
    category: 'Reconciliación',
  })
}
