import { generateDebtSchedule } from '../amortization'
import { debtScheduleTotal } from '../cardBilling'
import { exactCombination } from '../collectionSplit'
import { formatCOP } from '../format'
import { getLedger, reversedLedgerIds } from '../ledger'
import { getPocket, OPERATING_POCKET_ID, pocketDisplayLabel, pocketImpact } from '../pockets'
import { normalizeDebtorKey, receivableRemainingAmount } from '../receivable'
import type { Debt, FinancialState } from '../types'
import { normalizeText } from './normalize'
import type {
  SettlementDraft,
  SettlementOrder,
  SettlementPart,
  SettlementReview,
} from './settlement'
import { applySettlement } from './settlementEngine'

interface Account {
  id: string
  name: string
  party?: string
  balance: number
  debt?: Debt
}

function accounts(state: FinancialState, collect: boolean): Account[] {
  if (collect)
    return state.receivables
      .map((r) => ({
        id: r.id,
        name: r.title,
        party: r.debtor,
        balance: receivableRemainingAmount(r),
      }))
      .filter((r) => r.balance > 0)
  return state.debts
    .filter((d) => d.active && d.balance > 0)
    .map((debt) => ({
      id: debt.id,
      name: debt.name,
      party: debt.creditor,
      balance: debtScheduleTotal(debt),
      debt,
    }))
}

function match(draft: SettlementDraft, all: Account[]) {
  if (draft.targetId !== undefined) return all.filter((a) => a.id === draft.targetId)
  const key = normalizeText(draft.party ?? '').text
  if (!key) return []
  const exact: Account[] = []
  const partial: Account[] = []
  for (const account of all) {
    const terms = [account.party, account.name, account.debt?.cardLast4].map(
      (value) => normalizeText(value ?? '').text,
    )
    if (terms.includes(key)) exact.push(account)
    else if (terms.some((term) => ` ${term} `.includes(` ${key} `))) partial.push(account)
  }
  return exact.length ? exact : partial
}

function schedule(account: Account, anchor: string) {
  const debt = account.debt
  return debt
    ? generateDebtSchedule(debt, debt.scheduleStartDateISO ?? anchor, 1).rows[0]
    : undefined
}

// A unique single balance wins even when smaller accounts add up to the same total.
function suggest(rows: SettlementPart[], amount: number) {
  const total = rows.reduce((sum, r) => sum + r.amount, 0)
  if (amount >= total) return rows
  if (rows.length === 1) return [{ id: rows[0]!.id, amount }]
  const singles = rows.filter((r) => r.amount === amount)
  if (singles.length) return singles.length === 1 ? singles : undefined
  return exactCombination(rows, amount)
}

function warnings(state: FinancialState, order: SettlementOrder, amount: number) {
  const messages: string[] = []
  if (order.affectsCash && order.dateISO < state.anchorDateISO)
    messages.push(
      'La fecha es anterior al saldo inicial. Si ya estaba incluido, desactiva «Afectar saldo del bolsillo».',
    )
  const pay = order.direction === 'pay'
  const reversed = reversedLedgerIds(state)
  if (
    getLedger(state).some(
      (e) =>
        e.effectiveDateISO === order.dateISO &&
        !e.reversesId &&
        !reversed.has(e.id) &&
        (e.kind === 'rule_payment' ||
          e.kind === (pay ? 'debt_payment' : 'receivable_collection')) &&
        (e.amount === (pay ? -amount : amount) ||
          (pay && order.parts.some((p) => e.sourceId === p.id && e.amount === -p.amount))),
    )
  ) {
    messages.push('Posible duplicado: ya hay un movimiento por el mismo monto en esa fecha.')
  }
  const pocket = getPocket(state, order.pocketId)
  if (pay && order.affectsCash && pocket) {
    const impact = pocketImpact(pocket, -amount)
    if (impact.overdrawn)
      messages.push(
        `${pocketDisplayLabel(pocket)} quedará en negativo: ${formatCOP(impact.after)}.`,
      )
  }
  return messages.join(' ') || undefined
}

export function reviewSettlement(
  draft: SettlementDraft,
  state: FinancialState,
  todayISO: string,
): SettlementReview {
  const collect = draft.direction === 'collect'
  const title = collect ? 'Cobro' : 'Pago de deuda'
  const independent = {
    label: collect ? 'Registrar como ingreso independiente' : 'Registrar como gasto independiente',
    patch: { independent: true },
  }
  if (draft.issue || draft.independent) return { title, prompt: draft.issue, choices: [] }
  const all = accounts(state, collect).filter(
    (account) => !draft.cardOnly || account.debt?.kind === 'credit_card',
  )
  const matches = match(draft, all)
  const first = matches[0]
  const partyKey = normalizeDebtorKey(first?.party ?? '')
  if (!first && draft.targetId && draft.refreshTurnId)
    return {
      title,
      prompt: 'Esta cuenta ya no está pendiente. Actualiza la consulta.',
      choices: [],
    }
  const choose = (list: Account[]) =>
    list.map((a) => ({
      label: [a.party, a.name, formatCOP(a.balance)].filter(Boolean).join(' · '),
      patch: { targetId: a.id, allocations: undefined, extraIncome: undefined },
    }))
  if (
    !first ||
    (matches.length > 1 &&
      (!partyKey || matches.some((a) => normalizeDebtorKey(a.party ?? '') !== partyKey)))
  ) {
    const key = normalizeText(draft.party ?? '').text
    const settled =
      !first &&
      !!key &&
      (collect
        ? state.receivables.some(
            (r) => normalizeText(r.debtor).text === key && receivableRemainingAmount(r) === 0,
          )
        : state.debts.some(
            (d) =>
              d.balance === 0 &&
              [d.creditor, d.name].some((name) => name && normalizeText(name).text === key),
          ))
    return {
      title,
      prompt: settled
        ? 'Esa cuenta ya está saldada. Comprueba si el pago ya se registró.'
        : !first && (draft.party || draft.targetId)
          ? 'No encontré esa cuenta pendiente. ¿Cuál quieres usar?'
          : '¿A qué cuenta corresponde?',
      choices: [...choose(first ? matches : all), independent],
    }
  }

  const multiple = matches.length > 1
  const review: SettlementReview = {
    title: multiple
      ? `${title} · ${first.party}`
      : [first.party, first.name].filter(Boolean).join(' · '),
    choices: multiple ? [...choose(matches), independent] : [],
  }
  const ask = (prompt: string) => ({ ...review, prompt })
  const mode = draft.mode
  if (!collect && !multiple && draft.amount && !draft.expectedDueDateISO) {
    review.choices.push(
      mode === 'extra'
        ? { label: 'Aplicar a la cuota', patch: { mode: 'installment' } }
        : { label: 'Aplicar solo a capital', patch: { mode: 'extra' } },
    )
  }
  const scheduled = mode === 'installment' || mode === 'minimum' || mode === 'statement'
  if (collect && (scheduled || mode === 'extra')) return ask('Revisa el tipo de cobro.')
  if (multiple && (scheduled || mode === 'extra')) return ask('¿A qué deuda corresponde el pago?')
  const schedules = matches.map((account) => schedule(account, state.anchorDateISO))
  const due = schedules[0]
  if (draft.expectedDueDateISO && draft.expectedDueDateISO !== due?.dateISO)
    return ask('Esta cuota ya no es la próxima pendiente. Actualiza la consulta.')
  let amount = draft.amount
  if (mode === 'minimum' || mode === 'statement') {
    if (first.debt?.kind !== 'credit_card') return ask('Elige una tarjeta de crédito.')
    const statement = due && first.debt.currentStatementOverride?.dueDateISO === due.dateISO
    if (
      amount === undefined &&
      (mode === 'statement'
        ? !statement
        : statement || first.debt.paymentStrategy !== 'minimum_estimated')
    ) {
      return ask(
        mode === 'statement'
          ? 'Indica el valor del extracto.'
          : 'Indica el pago mínimo de la tarjeta.',
      )
    }
  }

  const balances = matches.map((a, i) => ({
    id: a.id,
    amount: a.balance + (mode === 'extra' ? 0 : (schedules[i]?.interest ?? 0)),
  }))
  const total = balances.reduce((sum, row) => sum + row.amount, 0)
  if (amount === undefined) {
    if (mode === 'full') amount = total
    else if (mode === 'half') amount = Math.round(total / 2)
    else if (scheduled) amount = due?.payment
  }
  const extra = draft.extraIncome ?? 0
  if (!Number.isSafeInteger(extra) || extra < 0 || (!collect && extra))
    return ask('Revisa el ingreso adicional.')
  if (amount !== undefined && (!Number.isSafeInteger(amount) || amount <= 0))
    return ask('Revisa el monto.')
  const proposed =
    draft.allocations ?? (amount === undefined ? undefined : suggest(balances, amount - extra))
  if (multiple)
    review.rows = matches.map((a, i) => ({
      id: a.id,
      label: a.name,
      balance: balances[i]!.amount,
      amount: proposed?.find((p) => p.id === a.id)?.amount ?? 0,
    }))
  if (amount === undefined && !draft.allocations) {
    if (!mode) {
      if (!collect && !multiple && due)
        review.choices.push({
          label: `Cuota · ${formatCOP(due.payment)}`,
          patch: { mode: 'installment' },
        })
      if (first.debt?.kind === 'credit_card' && !multiple) {
        review.choices.push(
          { label: 'Pago mínimo', patch: { mode: 'minimum' } },
          { label: 'Valor del extracto', patch: { mode: 'statement' } },
        )
      }
      review.choices.push(
        { label: `Todo · ${formatCOP(total)}`, patch: { mode: 'full' } },
        { label: 'La mitad', patch: { mode: 'half' } },
      )
    }
    return ask(collect ? '¿Cuánto recibiste?' : '¿Cuánto pagaste?')
  }
  if (!proposed) return ask('Elige una cuenta o reparte el monto entre las cuentas.')
  if (
    proposed.some(
      (p) => !matches.some((a) => a.id === p.id) || !Number.isSafeInteger(p.amount) || p.amount < 0,
    ) ||
    new Set(proposed.map((p) => p.id)).size !== proposed.length
  )
    return ask('Revisa las cuentas y los montos del reparto.')
  const parts = proposed.filter((p) => p.amount > 0)
  const sum = parts.reduce((s, p) => s + p.amount, 0)
  amount ??= sum + extra
  if (collect && amount > total && !extra && sum === total) {
    const siblings = all.filter((a) => normalizeDebtorKey(a.party ?? '') === partyKey)
    if (partyKey && siblings.length > matches.length) {
      review.choices = [
        {
          label: 'Repartir entre las cuentas pendientes',
          patch: { party: first.party, targetId: undefined, allocations: undefined },
        },
        independent,
      ]
      return ask('El cobro supera el saldo de esta cuenta. Revisa las demás cuentas pendientes.')
    }
    const excess = amount - total
    review.choices = [
      {
        label: `Registrar ${formatCOP(excess)} como ingreso adicional`,
        patch: { extraIncome: excess },
      },
      independent,
    ]
    return ask(`El cobro supera el saldo en ${formatCOP(excess)}. ¿Qué hacemos con el excedente?`)
  }
  if (!collect && amount > total) return ask('El pago supera el saldo pendiente.')
  if (!parts.length || sum + extra !== amount)
    return ask(`El reparto debe sumar ${formatCOP(amount)}.`)
  const order: SettlementOrder = {
    direction: draft.direction,
    parts,
    dateISO: draft.dateISO,
    pocketId: draft.pocketId ?? OPERATING_POCKET_ID,
    affectsCash: draft.affectsCash,
    ...(extra ? { extraIncome: extra } : {}),
    ...(mode === 'extra' ? { extraPrincipal: true } : {}),
  }
  const result = applySettlement(state, order, todayISO, 'preview')
  if (!result.ok) return ask(result.error)
  const { principal, interest, remaining } = result
  return {
    ...review,
    order,
    principal,
    interest,
    remaining,
    before: remaining + principal,
    warning:
      [
        mode === 'minimum' && draft.amount === undefined
          ? 'El pago mínimo es estimado. Comprueba el monto en tu extracto.'
          : undefined,
        warnings(state, order, amount),
      ]
        .filter(Boolean)
        .join(' ') || undefined,
  }
}
