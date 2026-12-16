import { normalizeDebtorKey, receivableRemainingAmount } from '../receivable'
import type { Receivable } from '../types'
import type { TransactionObservation } from './types'

export type ReceivableMatchStrength = 'strong' | 'possible'

export type ReceivableMatchReason = 'person_and_amount' | 'person' | 'phone' | 'exact_amount'

export interface ReceivableMatch {
  receivable: Receivable
  remainingAmount: number
  strength: ReceivableMatchStrength
  reason: ReceivableMatchReason
  score: number
}

const STOP_WORDS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'san', 'cta', 'cuenta', 'pago'])

function foldName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function nameTokens(value: string): string[] {
  return foldName(value)
    .split(' ')
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
}

function digitsOnly(value: string | undefined): string {
  return value ? value.replace(/\D+/g, '') : ''
}

function matchesPerson(debtor: string, party: string | undefined): boolean {
  if (party === undefined) return false
  const foldedDebtor = foldName(debtor)
  const foldedParty = foldName(party)
  if (foldedDebtor === '' || foldedParty === '') return false
  if (foldedDebtor === foldedParty) return true
  if (foldedDebtor.length >= 4 && foldedParty.includes(foldedDebtor)) return true
  if (foldedParty.length >= 4 && foldedDebtor.includes(foldedParty)) return true

  const debtorTokens = nameTokens(debtor)
  const partyTokens = new Set(nameTokens(party))
  if (debtorTokens.length === 0 || partyTokens.size === 0) return false
  const overlap = debtorTokens.filter((token) => partyTokens.has(token))
  if (debtorTokens.length === 1) return overlap.length === 1
  return overlap.length >= 2 || (overlap.length === 1 && overlap[0]!.length >= 5)
}

function matchesPhone(
  contactPhone: string | undefined,
  observation: TransactionObservation,
): boolean {
  const phoneDigits = digitsOnly(contactPhone)
  if (phoneDigits.length < 4) return false
  const last4 = phoneDigits.slice(-4)
  const last10 = phoneDigits.slice(-10)
  const candidates = [
    digitsOnly(observation.counterpartyAccount),
    digitsOnly(observation.payer),
    digitsOnly(observation.merchant),
  ].filter((value) => value.length >= 4)

  for (const candidate of candidates) {
    if (candidate.length >= 7 && last10.length >= 7 && candidate.endsWith(last10)) return true
    if (candidate === last4) return true
  }
  return false
}

/**
 * Ranks pending receivables that could correspond to an incoming bank message.
 * Pure: never mutates state; callers use it to surface a one-tap suggestion
 * and to hold back blind quick-register prompts when a strong match exists.
 */
export function matchReceivablesForObservation(
  receivables: readonly Receivable[],
  observation: TransactionObservation | undefined,
): ReceivableMatch[] {
  if (observation === undefined) return []
  if (observation.direction !== 'income' || observation.currency !== 'COP') return []
  if (!Number.isFinite(observation.amount) || observation.amount <= 0) return []

  const pending = receivables
    .map((receivable) => ({
      receivable,
      remainingAmount: receivableRemainingAmount(receivable),
    }))
    .filter(({ receivable, remainingAmount }) => !receivable.collected && remainingAmount > 0)

  if (pending.length === 0) return []

  const party = observation.payer ?? observation.merchant
  const amount = Math.round(observation.amount)
  const exactAmountCount = pending.filter(
    ({ remainingAmount }) => remainingAmount === amount,
  ).length

  const matches: ReceivableMatch[] = []
  for (const { receivable, remainingAmount } of pending) {
    const phoneHit = matchesPhone(receivable.contactPhone, observation)
    const personHit = matchesPerson(receivable.debtor, party)
    const exactAmount = remainingAmount === amount
    const withinRemaining = amount <= Math.round(remainingAmount * 1.05)

    if (phoneHit) {
      matches.push({
        receivable,
        remainingAmount,
        strength: withinRemaining ? 'strong' : 'possible',
        reason: 'phone',
        score: exactAmount ? 100 : withinRemaining ? 90 : 70,
      })
      continue
    }

    if (personHit) {
      // Refunds only match when the person explicitly matches.
      matches.push({
        receivable,
        remainingAmount,
        strength: withinRemaining ? 'strong' : 'possible',
        reason: exactAmount ? 'person_and_amount' : 'person',
        score: exactAmount ? 95 : withinRemaining ? 85 : 65,
      })
      continue
    }

    if (observation.type === 'transfer_in' && exactAmount) {
      matches.push({
        receivable,
        remainingAmount,
        strength: exactAmountCount === 1 ? 'strong' : 'possible',
        reason: 'exact_amount',
        score: exactAmountCount === 1 ? 80 : 55,
      })
    }
  }

  matches.sort(
    (a, b) =>
      b.score - a.score ||
      a.receivable.expectedDateISO.localeCompare(b.receivable.expectedDateISO) ||
      a.receivable.id.localeCompare(b.receivable.id),
  )
  return matches
}

export function bestReceivableMatch(
  receivables: readonly Receivable[],
  observation: TransactionObservation | undefined,
): ReceivableMatch | undefined {
  return matchReceivablesForObservation(receivables, observation)[0]
}

/** A matching person takes priority over someone else's exact debt. */
export function bestDebtorMatch(
  receivables: readonly Receivable[],
  observation: TransactionObservation | undefined,
): string | undefined {
  if (
    observation?.direction !== 'income' ||
    observation.currency !== 'COP' ||
    !Number.isSafeInteger(observation.amount) ||
    observation.amount <= 0
  )
    return
  const people = new Set<string>()
  const amounts = new Set<string>()
  const totals = new Map<string, number>()
  for (const row of receivables) {
    const remaining = receivableRemainingAmount(row)
    if (!remaining) continue
    const key = normalizeDebtorKey(row.debtor)
    if (
      matchesPerson(row.debtor, observation.payer ?? observation.merchant) ||
      matchesPhone(row.contactPhone, observation)
    )
      people.add(key)
    if (remaining === observation.amount) amounts.add(key)
    totals.set(key, (totals.get(key) ?? 0) + remaining)
  }
  if (people.size) return people.size === 1 ? [...people][0] : undefined
  if (observation.type !== 'transfer_in') return
  for (const [key, total] of totals) if (total === observation.amount) amounts.add(key)
  return amounts.size === 1 ? [...amounts][0] : undefined
}
