import { daysBetweenISO } from './format'
import { appendLedgerEntry, findOpenOccurrencePayment, refundTotals } from './ledger'
import { applyPocketDeltas, getPocket } from './pockets'
import type {
  FinancialState,
  OccurrencePartialPayment,
  PocketDeltas,
  PocketId,
  TimelineEvent,
  VehicleExpenseKind,
} from './types'

/** Vehicle attribution frozen into snapshots/ledger at payment time. */
function vehicleFieldsFor(
  state: FinancialState,
  key: string,
  snapshot?: { vehicleId?: string; vehicleExpenseKind?: VehicleExpenseKind },
): { vehicleId?: string; vehicleExpenseKind?: VehicleExpenseKind } {
  if (snapshot?.vehicleId !== undefined) {
    return {
      vehicleId: snapshot.vehicleId,
      ...(snapshot.vehicleExpenseKind !== undefined
        ? { vehicleExpenseKind: snapshot.vehicleExpenseKind }
        : {}),
    }
  }
  const ruleId = ruleIdFromOccurrenceKey(key)
  const rule = ruleId !== undefined ? state.rules.find((item) => item.id === ruleId) : undefined
  if (rule?.vehicleId === undefined) return {}
  return {
    vehicleId: rule.vehicleId,
    ...(rule.vehicleExpenseKind !== undefined
      ? { vehicleExpenseKind: rule.vehicleExpenseKind }
      : {}),
  }
}

function ruleIdFromOccurrenceKey(key: string): string | undefined {
  if (key.length < 12 || key[key.length - 11] !== ':') return undefined
  return key.slice(0, -11)
}

function isValidISODate(value: string): boolean {
  try {
    daysBetweenISO(value, value)
    return true
  } catch {
    return false
  }
}

function signedFor(kind: 'income' | 'expense', unsigned: number): number {
  return kind === 'income' ? unsigned : -unsigned
}

/** Partial payments recorded against one occurrence (empty when none). */
export function occurrencePartialPayments(
  state: FinancialState,
  key: string,
): readonly OccurrencePartialPayment[] {
  return state.paidOccurrencePartials?.[key] ?? []
}

export interface OccurrencePaymentSummary {
  partials: readonly OccurrencePartialPayment[]
  /** Signed cumulative already received/recorded against the occurrence. */
  paidAmount: number
  /** Signed programmed total, when known (frozen snapshot or caller-provided). */
  expectedAmount?: number
  /** Signed still missing (expected - paid). Undefined when the expected total is unknown. */
  remainingAmount?: number
  isPartial: boolean
  isComplete: boolean
}

export function summarizeOccurrencePayments(
  state: FinancialState,
  key: string,
  expectedSignedAmount?: number,
): OccurrencePaymentSummary {
  const partials = occurrencePartialPayments(state, key)
  const snapshot = state.paidOccurrenceSnapshots?.[key]
  const paidAmount =
    partials.length > 0
      ? signedFor(
          snapshot?.kind ?? 'income',
          partials.reduce((sum, item) => sum + item.amount, 0),
        )
      : (snapshot?.amount ?? 0)
  const expectedAmount =
    expectedSignedAmount ??
    snapshot?.expectedAmount ??
    (partials.length > 0 ? snapshot?.amount : undefined)
  const isComplete = state.paidOccurrenceKeys[key] === true
  return {
    partials,
    paidAmount,
    ...(expectedAmount !== undefined ? { expectedAmount } : {}),
    ...(expectedAmount !== undefined ? { remainingAmount: expectedAmount - paidAmount } : {}),
    isPartial: partials.length > 0 && !isComplete,
    isComplete,
  }
}

/** Bind a single expense to its actual source without editing the schedule. */
export function expensePaymentEvent(
  state: FinancialState,
  event: TimelineEvent,
  pocketId: PocketId,
) {
  const pocket = getPocket(state, pocketId)
  const frozen = state.paidOccurrenceSnapshots?.[event.key]?.pocketId
  if (
    !pocket ||
    pocket.archived ||
    event.kind !== 'expense' ||
    event.source !== 'rule' ||
    (frozen !== undefined && frozen !== pocketId) ||
    state.goals?.some((goal) => goal.status === 'active' && goal.vehicleRuleId === event.ruleId)
  )
    return undefined
  return { ...event, pocketId }
}

export interface OccurrencePartialPaymentInput {
  /** The first installment fixes the source for this occurrence only. */
  paymentPocketId?: PocketId
  /** Unsigned COP amount of this installment. */
  amount: number
  dateISO: string
  affectBalance?: boolean
  /** Promised date for the remaining balance. Only stored while still incomplete. `undefined` keeps the previously recorded date; `null` clears it. */
  remainingDateISO?: string | null
  /** Close the occurrence with the cumulative total even if it differs from the programmed amount. */
  closeWithAmount?: boolean
  /** True when this installment settles a previously scheduled commitment. */
  fromCommitment?: boolean
}

export type OccurrencePartialResult =
  | { ok: true; state: FinancialState }
  | { ok: false; error: string }

function adjustmentFromPartials(
  partials: readonly OccurrencePartialPayment[],
  kind: 'income' | 'expense',
  pocketId: PocketId,
): { pocketId: PocketId; amount: number } {
  const amount = partials.reduce(
    (sum, item) => sum + (item.cashAffected ? signedFor(kind, item.amount) : 0),
    0,
  )
  return { pocketId, amount }
}

/**
 * Records one installment against a rule occurrence without marking it paid
 * until the cumulative received reaches the programmed total (or the caller
 * explicitly closes it with a different total). The programmed total is
 * frozen in the snapshot at the first installment, so later rule edits never
 * move the goalposts. Each installment appends its own ledger entry, so
 * closing summaries and queries see the real cash dates.
 */
export function registerOccurrencePartialPayment(
  state: FinancialState,
  key: string,
  event: TimelineEvent,
  input: OccurrencePartialPaymentInput,
  todayISO: string = input.dateISO,
): OccurrencePartialResult {
  if (event.source !== 'rule' || event.skipped) {
    return { ok: false, error: 'Solo puedes registrar pagos parciales de una ocurrencia activa.' }
  }
  if (state.paidOccurrenceKeys[key] === true) {
    return { ok: false, error: 'Esta ocurrencia ya está pagada por completo.' }
  }
  const amount = Math.round(input.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Ingresa un monto mayor a $0.' }
  }
  if (!isValidISODate(input.dateISO)) {
    return { ok: false, error: 'La fecha del pago no es válida.' }
  }
  if (
    input.remainingDateISO !== undefined &&
    input.remainingDateISO !== null &&
    !isValidISODate(input.remainingDateISO)
  ) {
    return { ok: false, error: 'La fecha esperada de la corrección no es válida.' }
  }

  const existingPartials = occurrencePartialPayments(state, key)
  const snapshot = state.paidOccurrenceSnapshots?.[key]
  const kind = snapshot?.kind ?? (event.kind === 'income' ? 'income' : 'expense')
  const pocketId =
    input.paymentPocketId !== undefined && input.affectBalance !== false
      ? expensePaymentEvent(state, event, input.paymentPocketId)?.pocketId
      : (snapshot?.pocketId ?? event.pocketId)
  if (pocketId === undefined) return { ok: false, error: 'Revisa el bolsillo de este pago.' }
  const expectedSigned =
    snapshot?.expectedAmount ?? event.expectedAmount ?? snapshot?.amount ?? event.amount
  if (!Number.isFinite(expectedSigned) || expectedSigned === 0) {
    return { ok: false, error: 'No se conoce el monto programado de esta ocurrencia.' }
  }
  const expectedAbs = Math.abs(Math.round(expectedSigned))
  const paidAbs =
    existingPartials.length > 0 ? existingPartials.reduce((sum, item) => sum + item.amount, 0) : 0
  const newAbs = paidAbs + amount
  const closeWithAmount = input.closeWithAmount === true
  if (newAbs > expectedAbs && !closeWithAmount) {
    return {
      ok: false,
      error: `El pago supera el faltante de ${formatAbs(expectedAbs - paidAbs)}.`,
    }
  }
  const completes = closeWithAmount || newAbs >= expectedAbs
  const cashAffected = input.affectBalance ?? true
  const signedPayment = signedFor(kind, amount)
  const newPaidSigned = signedFor(kind, newAbs)
  const finalExpectedSigned =
    completes && closeWithAmount ? newPaidSigned : Math.round(expectedSigned)

  const programmedSigned = Math.round(snapshot?.programmedAmount ?? expectedSigned)
  const partial: OccurrencePartialPayment = {
    id: `pp-${existingPartials.length + 1}`,
    amount,
    pocketId,
    dateISO: input.dateISO,
    cashAffected,
    ...(completes && closeWithAmount ? { closedWithAmount: true } : {}),
  }
  const nextPartials = [...existingPartials, partial]

  const paidOccurrenceKeys = { ...state.paidOccurrenceKeys }
  if (completes) {
    paidOccurrenceKeys[key] = true
  } else {
    delete paidOccurrenceKeys[key]
  }

  const paidOccurrencePartials = { ...state.paidOccurrencePartials }
  paidOccurrencePartials[key] = nextPartials

  const paidOccurrenceAdjustments = { ...state.paidOccurrenceAdjustments }
  paidOccurrenceAdjustments[key] = adjustmentFromPartials(nextPartials, kind, pocketId)

  const remainingDateISO = completes
    ? undefined
    : input.remainingDateISO === null
      ? undefined
      : (input.remainingDateISO ?? snapshot?.remainingExpectedDateISO)
  const paidOccurrenceSnapshots = { ...state.paidOccurrenceSnapshots }
  paidOccurrenceSnapshots[key] = {
    title: snapshot?.title ?? event.title,
    category: snapshot?.category ?? event.category,
    kind,
    amount: newPaidSigned,
    pocketId,
    scheduledDateISO: snapshot?.scheduledDateISO ?? event.scheduledDateISO,
    paidAtISO: input.dateISO,
    expectedAmount: finalExpectedSigned,
    programmedAmount: programmedSigned,
    ...(remainingDateISO !== undefined ? { remainingExpectedDateISO: remainingDateISO } : {}),
    ...vehicleFieldsFor(state, key, snapshot),
  }

  const ruleId = ruleIdFromOccurrenceKey(key)
  const deltas: PocketDeltas = cashAffected ? { [pocketId]: signedPayment } : {}
  const next: FinancialState = {
    ...state,
    paidOccurrenceKeys,
    paidOccurrencePartials,
    paidOccurrenceAdjustments,
    paidOccurrenceSnapshots,
    pockets: applyPocketDeltas(state.pockets, deltas),
  }

  return {
    ok: true,
    state: appendLedgerEntry(next, {
      kind: 'rule_payment',
      effectiveDateISO: input.dateISO,
      recordedDateISO: todayISO,
      amount: signedPayment,
      pocketDeltas: deltas,
      cashAffected: cashAffected && signedPayment !== 0,
      title: snapshot?.title ?? event.title,
      category: snapshot?.category ?? event.category,
      ...vehicleFieldsFor(state, key, snapshot),
      ...(ruleId !== undefined ? { sourceId: ruleId } : {}),
      occurrenceKey: key,
      ...(input.fromCommitment ? { fromCommitment: true } : {}),
    }),
  }
}

function formatAbs(value: number): string {
  return `$${Math.abs(Math.round(value)).toLocaleString('es-CO')}`
}

/**
 * Reverses only the most recent installment. The pocket is restored unless
 * the installment was recorded as already-included or a later balance
 * reconciliation already absorbed it (cashAffected flipped to false there).
 */
export function reverseLastOccurrencePartialPayment(
  state: FinancialState,
  key: string,
  todayISO: string = state.anchorDateISO,
): OccurrencePartialResult {
  const partials = occurrencePartialPayments(state, key)
  if (partials.length === 0) {
    return { ok: false, error: 'Esta ocurrencia no tiene pagos parciales para revertir.' }
  }
  const snapshot = state.paidOccurrenceSnapshots?.[key]
  if (!snapshot) {
    return { ok: false, error: 'No se encontró el detalle de los pagos parciales.' }
  }
  const last = partials[partials.length - 1]!
  const signedLast = signedFor(snapshot.kind, last.amount)
  const cashSigned = last.cashAffected ? signedLast : 0
  const remainingPartials = partials.slice(0, -1)
  const open = findOpenOccurrencePayment(state, key)
  if (open && refundTotals(state).has(open.id))
    return { ok: false, error: 'Deshaz primero la devolución de este pago.' }

  const paidOccurrenceKeys = { ...state.paidOccurrenceKeys }
  delete paidOccurrenceKeys[key]

  const paidOccurrencePartials = { ...state.paidOccurrencePartials }
  if (remainingPartials.length > 0) {
    paidOccurrencePartials[key] = remainingPartials
  } else {
    delete paidOccurrencePartials[key]
  }

  const paidOccurrenceSnapshots = { ...state.paidOccurrenceSnapshots }
  const paidOccurrenceAdjustments = { ...state.paidOccurrenceAdjustments }
  if (remainingPartials.length > 0) {
    const cumulativeSigned = signedFor(
      snapshot.kind,
      remainingPartials.reduce((sum, item) => sum + item.amount, 0),
    )
    paidOccurrenceSnapshots[key] = {
      ...snapshot,
      amount: cumulativeSigned,
      // Reverting the installment that closed with a different total brings
      // back the originally programmed amount.
      ...(last.closedWithAmount === true && snapshot.programmedAmount !== undefined
        ? { expectedAmount: snapshot.programmedAmount }
        : {}),
      paidAtISO: remainingPartials[remainingPartials.length - 1]!.dateISO,
    }
    paidOccurrenceAdjustments[key] = adjustmentFromPartials(
      remainingPartials,
      snapshot.kind,
      snapshot.pocketId,
    )
  } else {
    delete paidOccurrenceSnapshots[key]
    delete paidOccurrenceAdjustments[key]
  }

  const ruleId = ruleIdFromOccurrenceKey(key)
  const deltas: PocketDeltas = cashSigned !== 0 ? { [last.pocketId]: -cashSigned } : {}
  const next: FinancialState = {
    ...state,
    paidOccurrenceKeys,
    paidOccurrencePartials,
    paidOccurrenceAdjustments,
    paidOccurrenceSnapshots,
    pockets: applyPocketDeltas(state.pockets, deltas),
  }

  return {
    ok: true,
    state: appendLedgerEntry(next, {
      kind: 'rule_payment_reversal',
      effectiveDateISO: open?.effectiveDateISO ?? last.dateISO,
      recordedDateISO: todayISO,
      amount: -signedLast,
      pocketDeltas: deltas,
      cashAffected: cashSigned !== 0,
      title: snapshot.title,
      category: snapshot.category,
      ...vehicleFieldsFor(state, key, snapshot),
      ...(ruleId !== undefined ? { sourceId: ruleId } : {}),
      occurrenceKey: key,
      ...(open ? { reversesId: open.id } : {}),
    }),
  }
}

/**
 * Changes the cash balance only for payments recorded since reconciliation.
 * Every transition also appends an immutable ledger entry, so deleting the
 * rule later never erases what actually moved.
 *
 * Occurrences with partial payments keep their own semantics here: paying
 * registers only the missing remainder, and unmarking reverses every
 * installment (one reversal entry each, newest first).
 */
export function setOccurrencePaid(
  state: FinancialState,
  key: string,
  paid: boolean,
  event?: TimelineEvent,
  affectBalance = true,
  todayISO: string = event?.scheduledDateISO ?? state.anchorDateISO,
  recordedDateISO: string = todayISO,
  fromCommitment?: boolean,
): FinancialState {
  const wasPaid = state.paidOccurrenceKeys[key] === true
  if (paid === wasPaid) return state
  if (
    !paid &&
    refundTotals(state).size &&
    state.ledger?.some((e) => e.occurrenceKey === key && refundTotals(state).has(e.id))
  )
    return state

  const partials = occurrencePartialPayments(state, key)
  if (partials.length > 0) {
    if (paid) {
      if (event?.source !== 'rule' || event.skipped) return state
      const summary = summarizeOccurrencePayments(state, key)
      if (summary.remainingAmount === undefined) return state
      const remainingAbs = Math.abs(Math.round(summary.remainingAmount))
      if (remainingAbs <= 0) return state
      const result = registerOccurrencePartialPayment(
        state,
        key,
        event,
        {
          amount: remainingAbs,
          dateISO: todayISO,
          affectBalance,
          ...(fromCommitment ? { fromCommitment: true } : {}),
        },
        todayISO,
      )
      return result.ok ? result.state : state
    }
    let next = state
    while (occurrencePartialPayments(next, key).length > 0) {
      const reversed = reverseLastOccurrencePartialPayment(next, key, todayISO)
      if (!reversed.ok) break
      next = reversed.state
    }
    return next
  }

  if (paid && (event?.source !== 'rule' || event.skipped)) return state

  const paidOccurrenceKeys = { ...state.paidOccurrenceKeys }
  const paidOccurrenceAdjustments = { ...state.paidOccurrenceAdjustments }
  const paidOccurrenceSnapshots = { ...state.paidOccurrenceSnapshots }
  const ruleId = ruleIdFromOccurrenceKey(key)
  let adjustment = 0
  let pocketId: PocketId = 'operating'

  if (paid && event) {
    paidOccurrenceKeys[key] = true
    adjustment = affectBalance ? event.amount : 0
    pocketId = event.pocketId
    paidOccurrenceAdjustments[key] = { pocketId, amount: adjustment }
    paidOccurrenceSnapshots[key] = {
      title: event.title,
      category: event.category,
      kind: event.kind === 'income' ? 'income' : 'expense',
      amount: event.amount,
      pocketId: event.pocketId,
      scheduledDateISO: event.scheduledDateISO,
      paidAtISO: todayISO,
      ...(event.expectedAmount !== undefined ? { expectedAmount: event.expectedAmount } : {}),
      ...vehicleFieldsFor(state, key),
    }
  } else {
    const recorded = paidOccurrenceAdjustments[key]
    const snapshot = paidOccurrenceSnapshots[key]
    delete paidOccurrenceKeys[key]
    if (recorded) {
      adjustment = -recorded.amount
      pocketId = recorded.pocketId
    } else if (snapshot) {
      pocketId = snapshot.pocketId
    }
    delete paidOccurrenceAdjustments[key]
    delete paidOccurrenceSnapshots[key]

    if (recorded || snapshot) {
      const reversal = findOpenOccurrencePayment(state, key)
      const deltas: PocketDeltas = adjustment !== 0 ? { [pocketId]: adjustment } : {}
      const next: FinancialState = {
        ...state,
        paidOccurrenceKeys,
        paidOccurrenceAdjustments,
        paidOccurrenceSnapshots,
        pockets: applyPocketDeltas(state.pockets, deltas),
      }
      return appendLedgerEntry(next, {
        kind: 'rule_payment_reversal',
        effectiveDateISO: reversal?.effectiveDateISO ?? snapshot?.paidAtISO ?? todayISO,
        recordedDateISO,
        amount: snapshot ? -snapshot.amount : -adjustment,
        pocketDeltas: deltas,
        cashAffected: adjustment !== 0,
        title: snapshot?.title ?? 'Pago revertido',
        // The original ledger category resurfaces once the editable snapshot is gone.
        category: reversal?.category ?? snapshot?.category ?? 'Movimientos',
        ...vehicleFieldsFor(state, key, snapshot),
        ...(ruleId !== undefined ? { sourceId: ruleId } : {}),
        occurrenceKey: key,
        ...(reversal ? { reversesId: reversal.id } : {}),
      })
    }

    return {
      ...state,
      paidOccurrenceKeys,
      paidOccurrenceAdjustments,
      paidOccurrenceSnapshots,
    }
  }

  const deltas: PocketDeltas = adjustment !== 0 ? { [pocketId]: adjustment } : {}
  const next: FinancialState = {
    ...state,
    paidOccurrenceKeys,
    paidOccurrenceAdjustments,
    paidOccurrenceSnapshots,
    pockets: applyPocketDeltas(state.pockets, deltas),
  }

  if (!event) return next

  return appendLedgerEntry(next, {
    kind: 'rule_payment',
    effectiveDateISO: todayISO,
    recordedDateISO,
    amount: event.amount,
    pocketDeltas: deltas,
    cashAffected: affectBalance && adjustment !== 0,
    title: event.title,
    category: event.category,
    ...vehicleFieldsFor(state, key),
    ...(ruleId !== undefined ? { sourceId: ruleId } : {}),
    occurrenceKey: key,
    ...(fromCommitment ? { fromCommitment: true } : {}),
  })
}
