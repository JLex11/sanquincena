import { generateDebtSchedule, openInstallment } from './amortization'
import { debtMonthlyFees } from './cardBilling'
import { allDebtGroupPayments, debtGroupPayments, undoDebtPayment } from './debtGroup'
import { recordDebtInstallment } from './debtPayment'
import { ledgerPrimaryPocketId, reversedLedgerIds } from './ledger'
import { OPERATING_POCKET_ID } from './pockets'
import type { Debt, FinancialState, LedgerEntry } from './types'

export interface DebtSplitUpdate {
  groupId: string
  version: string
  parts: { debtId: string; amount: number }[]
}

export interface DebtSplitDetail {
  groupId: string
  version: string
  total: number
  dateISO: string
  pocketId?: string
  revision: number
  parts: {
    id: string
    debtId: string
    name: string
    amount: number
    maximum: number
    dueAmount: number
    dueDateISO: string
  }[]
  alternatives: {
    debtId: string
    name: string
    maximum: number
    dueAmount: number
    dueDateISO: string
  }[]
  blocked?: string
  previous: { dateISO: string; parts: { id: string; name: string; amount: number }[] }[]
}

function label(debt: Debt) {
  return debt.creditor && debt.creditor !== debt.name
    ? `${debt.name} · ${debt.creditor}`
    : debt.name
}

function readPart(state: FinancialState, e: LedgerEntry) {
  const debt = state.debts.find((d) => d.id === e.sourceId)
  return {
    id: e.id,
    debtId: e.sourceId ?? '',
    name: debt ? label(debt) : e.title,
    amount: -e.amount,
    maximum: 0,
    dueAmount: 0,
    dueDateISO: e.effectiveDateISO,
  }
}

export function linkedSplitDetail(
  state: FinancialState,
  ids: readonly string[],
): DebtSplitDetail | undefined {
  const reversed = reversedLedgerIds(state)
  const entries = (state.ledger ?? []).filter(
    (e) => ids.includes(e.id) && e.kind === 'debt_payment' && e.amount < 0 && !reversed.has(e.id),
  )
  const first = entries[0]
  if (!first || ids.length < 2 || entries.length !== ids.length) return
  const pocketId = ledgerPrimaryPocketId(first)
  return {
    groupId: '',
    revision: 0,
    version: '',
    dateISO: first.effectiveDateISO,
    pocketId: entries.every((e) => ledgerPrimaryPocketId(e) === pocketId) ? pocketId : undefined,
    total: entries.reduce((sum, e) => sum - e.amount, 0),
    parts: entries.map((e) => readPart(state, e)),
    previous: [],
    alternatives: [],
    blocked:
      'Estos pagos se registraron por separado. Desvincula el mensaje en el Buzón para corregirlos.',
  }
}

const changed = 'El reparto cambió. Vuelve a abrirlo para revisar los pagos.'

function prepare(state: FinancialState, groupId: string, today?: string) {
  if (!groupId) return
  const active = debtGroupPayments(state, groupId)
  const first = active[0]
  if (!first) return
  const dateISO = first.payment.paidDateISO
  const revision = first.payment.bankRevision ?? 0
  const rows = allDebtGroupPayments(state, groupId)
  const entries = new Map(
    (state.ledger ?? []).filter((e) => e.kind === 'debt_payment').map((e) => [e.sourceRecordId, e]),
  )
  const origin = entries.get(first.payment.id)
  if (!origin) return
  const pocketId = ledgerPrimaryPocketId(origin)
  const restored = undoDebtPayment(
    state,
    first.debtId,
    today ?? dateISO,
    first.payment.id,
    undefined,
    true,
  )
  let blocked = restored.ok ? undefined : restored.error
  if (pocketId && !state.pockets.some((p) => p.id === pocketId && !p.archived))
    blocked = 'El bolsillo del pago ya no está disponible.'
  const previous = new Map<number, DebtSplitDetail['previous'][number]>()
  const parts: DebtSplitDetail['parts'] = []
  for (const { payment } of rows) {
    const entry = entries.get(payment.id)
    if (!entry) return
    const part = readPart(state, entry)
    if (payment.reversed) {
      const index = payment.bankRevision ?? 0
      const prior = previous.get(index) ?? { dateISO: entry.recordedDateISO, parts: [] }
      prior.parts.push({
        id: entry.id,
        amount: part.amount,
        name: entry.title.replace(/^(Abono · |Cuota )/, ''),
      })
      previous.set(index, prior)
    } else {
      if (
        payment.paidDateISO !== dateISO ||
        payment.cashDebited !== first.payment.cashDebited ||
        ledgerPrimaryPocketId(entry) !== pocketId ||
        entry.cashAffected !== !!pocketId ||
        (pocketId &&
          (entry.pocketDeltas[pocketId] !== entry.amount ||
            Object.keys(entry.pocketDeltas).length !== 1))
      )
        blocked = changed
      parts.push(part)
    }
  }
  const alternatives: DebtSplitDetail['alternatives'] = []
  if (restored.ok) {
    for (const debt of restored.state.debts) {
      const row =
        debt.active && debt.balance > 0
          ? generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, 1).rows[0]
          : undefined
      const part = parts.find((p) => p.debtId === debt.id)
      const original = active.find((p) => p.debtId === debt.id)?.payment
      const open = openInstallment(debt)
      const rowFees = open?.dueDateISO === row?.dateISO ? (open?.fees ?? 0) : debtMonthlyFees(debt)
      if (
        original &&
        (!row ||
          row.dateISO !== original.dueDateISO ||
          row.startingBalance !== original.startingBalance ||
          (original.remainingInstallment
            ? row.payment !==
              original.payment +
                original.remainingInstallment.payment +
                (original.remainingInstallment.fees ?? 0)
            : row.payment > original.payment) ||
          row.interest !== original.interest + (original.remainingInstallment?.interest ?? 0))
      )
        blocked = 'La cuota cambió después de la transferencia.'
      if (!row) continue
      const target = {
        debtId: debt.id,
        name: label(debt),
        maximum: row.startingBalance + row.interest + rowFees,
        dueDateISO: row.dateISO,
        dueAmount: row.payment,
      }
      if (part) Object.assign(part, target)
      else if (
        !debt.payments?.some((p) => !p.reversed && p.paidDateISO > dateISO) &&
        !debt.extraPayments.some((p) => p.dateISO > dateISO)
      )
        alternatives.push(target)
    }
  }
  const detail: DebtSplitDetail = {
    groupId,
    revision,
    dateISO,
    pocketId,
    parts,
    alternatives,
    blocked,
    previous: [...previous].sort(([a], [b]) => b - a).map(([, value]) => value),
    version: JSON.stringify([
      groupId,
      revision,
      dateISO,
      pocketId,
      first.payment.cashDebited,
      parts,
      alternatives,
    ]),
    total: parts.reduce((sum, p) => sum + p.amount, 0),
  }
  return { detail, restored, reconciled: !!pocketId && !first.payment.cashDebited }
}

export function debtSplitDetail(state: FinancialState, groupId: string) {
  return prepare(state, groupId)?.detail
}

export function correctDebtSplit(
  state: FinancialState,
  input: DebtSplitUpdate,
  today: string,
): ReturnType<typeof recordDebtInstallment> {
  const prepared = prepare(state, input.groupId, today)
  const stale = { ok: false as const, error: changed }
  if (!prepared) return stale
  const { detail, restored, reconciled } = prepared
  if (!restored.ok) return restored
  if (detail.blocked) return { ok: false, error: detail.blocked }
  if (input.version !== detail.version || detail.dateISO > today) return stale
  const targets = [...detail.parts, ...detail.alternatives]
  const seen = new Set<string>()
  let next = restored.state
  let remaining = detail.total
  const revision = detail.revision + 1
  if (!Number.isSafeInteger(revision) || !Number.isSafeInteger(remaining)) return stale
  for (const part of input.parts) {
    const target = targets.find((t) => t.debtId === part.debtId)
    if (
      !target ||
      seen.has(part.debtId) ||
      !Number.isSafeInteger(part.amount) ||
      part.amount <= 0 ||
      part.amount > target.maximum ||
      part.amount > remaining
    )
      return stale
    const id = `${detail.groupId}:r${revision}:${seen.size}`
    const result = recordDebtInstallment(
      next,
      part.debtId,
      today,
      id,
      target.dueDateISO,
      !!detail.pocketId,
      part.amount,
      {
        pocketId: detail.pocketId ?? OPERATING_POCKET_ID,
        paidDateISO: detail.dateISO,
        groupId: detail.groupId,
        revision,
        reconciled,
      },
    )
    if (!result.ok) return result
    if (result.state.ledger?.at(-1)?.amount !== -part.amount) return stale
    next = result.state
    remaining -= part.amount
    seen.add(part.debtId)
  }
  if (
    remaining !== 0 ||
    detail.parts.every((p) =>
      input.parts.some((t) => t.debtId === p.debtId && t.amount === p.amount),
    )
  )
    return stale
  // Corrections redistribute one historical outflow, including after reconciliation.
  return { ok: true, state: { ...next, pockets: state.pockets } }
}
