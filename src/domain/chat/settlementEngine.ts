import { debtScheduleTotal } from '../cardBilling'
import { recordDebtInstallment, recordExtraDebtPaymentInState } from '../debtPayment'
import { normalizeDebtorKey, recordCollectionSplit } from '../receivable'
import { isValidISODate } from '../recurrence/cadence'
import type { FinancialState } from '../types'
import type { SettlementOrder, SettlementResult } from './settlement'

const invalid = () => ({
  ok: false as const,
  error: 'Revisa el monto y el reparto entre las cuentas.',
})
const later = () => ({
  ok: false as const,
  error: 'Hay movimientos posteriores en esta cuenta. Revisa la fecha.',
})

export function applySettlement(
  state: FinancialState,
  order: SettlementOrder,
  todayISO: string,
  id: string,
): SettlementResult {
  const {
    parts,
    dateISO,
    pocketId,
    affectsCash,
    direction,
    extraIncome = 0,
    extraPrincipal = false,
  } = order
  if (!isValidISODate(dateISO) || !isValidISODate(todayISO) || dateISO > todayISO)
    return { ok: false, error: 'Elige una fecha válida hasta hoy.' }
  if (
    !id.trim() ||
    !Array.isArray(parts) ||
    !parts.length ||
    typeof affectsCash !== 'boolean' ||
    typeof extraPrincipal !== 'boolean' ||
    !Number.isSafeInteger(extraIncome) ||
    extraIncome < 0 ||
    (direction !== 'pay' && direction !== 'collect') ||
    (direction === 'pay' && extraIncome > 0) ||
    (extraPrincipal && direction !== 'pay')
  )
    return invalid()

  const targets = new Set<string>()
  let total = extraIncome
  for (const part of parts) {
    if (!part?.id || targets.has(part.id) || !Number.isSafeInteger(part.amount) || part.amount <= 0)
      return invalid()
    targets.add(part.id)
    total += part.amount
  }
  if (!Number.isSafeInteger(total)) return invalid()
  const pocket = state.pockets.find((p) => p.id === pocketId && !p.archived)
  const delta = direction === 'pay' ? -total : total
  if (
    !pocket ||
    (affectsCash &&
      (!Number.isFinite(pocket.balance) ||
        Math.abs(pocket.balance + delta) > Number.MAX_SAFE_INTEGER))
  )
    return { ok: false, error: 'Revisa el bolsillo seleccionado.' }

  if (direction === 'collect') {
    for (const row of state.receivables) {
      if (!targets.has(row.id)) continue
      if (
        (row.disbursedAtISO && row.disbursedAtISO > dateISO) ||
        row.collections?.some((c) => !c.reversed && c.dateISO > dateISO)
      )
        return later()
    }
    const result = recordCollectionSplit(
      state,
      {
        allocations: parts.map(({ id: receivableId, amount }) => ({ receivableId, amount })),
        amount: total,
        dateISO,
        pocketId,
        affectsCash,
        extraIncome,
      },
      `split:${id}`,
    )
    if (!result.ok) return { ok: false, error: result.error }
    // The split helper records a single receipt and defaults both dates to the collection day.
    const ledger = result.state.ledger
    const receipt = ledger?.at(-1)
    if (!ledger || !receipt || receipt.amount !== total) return invalid()
    const next =
      dateISO === todayISO
        ? result.state
        : {
            ...result.state,
            ledger: [...ledger.slice(0, -1), { ...receipt, recordedDateISO: todayISO }],
          }
    return {
      ok: true,
      state: next,
      principal: total - extraIncome,
      interest: 0,
      remaining: result.remainingAfter,
    }
  }

  const split = parts.length > 1
  const recordIds = new Set(parts.map((_, i) => (split ? `${id}:${i}` : id)))
  recordIds.add(id)
  if (
    state.debts.some(
      (d) =>
        d.payments?.some((p) => recordIds.has(p.id) || p.bankGroupId === id) ||
        d.extraPayments.some((p) => recordIds.has(p.id)),
    ) ||
    state.ledger?.some((e) => e.sourceRecordId && recordIds.has(e.sourceRecordId))
  )
    return { ok: false, error: 'Este pago ya se registró.' }

  let next = state
  let principal = 0
  let interest = 0
  let remaining = 0
  let party: string | undefined
  for (const [i, part] of parts.entries()) {
    const debt = state.debts.find((d) => d.id === part.id)
    if (!debt) return invalid()
    if (split) {
      const key = normalizeDebtorKey(debt.creditor ?? '')
      if (!key || (party && key !== party)) return invalid()
      party = key
    }
    if (
      debt.payments?.some((p) => !p.reversed && p.paidDateISO > dateISO) ||
      debt.extraPayments.some((p) => p.dateISO > dateISO) ||
      debt.installmentPlans?.some((p) => !p.reversed && p.purchaseDateISO > dateISO)
    )
      return later()

    const recordId = split ? `${id}:${i}` : id
    const result = extraPrincipal
      ? recordExtraDebtPaymentInState(next, debt.id, part.amount, dateISO, recordId, affectsCash, {
          pocketId,
          recordedDateISO: todayISO,
        })
      : recordDebtInstallment(
          next,
          debt.id,
          todayISO,
          recordId,
          undefined,
          affectsCash,
          part.amount,
          {
            pocketId,
            paidDateISO: dateISO,
            ...(split ? { groupId: id } : {}),
          },
        )
    if (!result.ok) return result
    // Both domain transitions can cap the payment. Never commit a smaller transfer.
    const entry = result.state.ledger?.at(-1)
    if (!entry || entry.amount !== -part.amount)
      return { ok: false, error: 'El pago supera el saldo pendiente.' }
    principal += entry.principal ?? 0
    interest += entry.interest ?? 0
    remaining += debtScheduleTotal(debt) - (entry.principal ?? 0)
    next = result.state
  }
  if (principal + interest !== total || !Number.isSafeInteger(remaining) || remaining < 0)
    return invalid()
  return { ok: true, state: next, principal, interest, remaining }
}
