import {
  groupReceivablesByDebtor,
  receivableCollectedAmount,
  receivableRemainingAmount,
} from '../../domain/receivable'
import type { Receivable } from '../../domain/types'

export type CollectionBucket = 'recovered' | 'pending' | 'overdue'

export function receivableBreakdown(accounts: readonly Receivable[], today: string) {
  const totals = { recovered: 0, pending: 0, overdue: 0 }
  const subsets: Record<CollectionBucket, Receivable[]> = {
    recovered: [],
    pending: [],
    overdue: [],
  }
  for (const account of accounts) {
    const recovered = receivableCollectedAmount(account)
    if (recovered > 0) {
      totals.recovered += recovered
      subsets.recovered.push(account)
    }
    const remaining = receivableRemainingAmount(account)
    if (remaining > 0) {
      const bucket = account.expectedDateISO < today ? 'overdue' : 'pending'
      totals[bucket] += remaining
      subsets[bucket].push(account)
    }
  }
  const outstanding = totals.pending + totals.overdue
  return {
    totals,
    outstanding,
    total: outstanding + totals.recovered,
    groupsFor(bucket?: CollectionBucket) {
      return groupReceivablesByDebtor(bucket ? subsets[bucket] : accounts, today)
    },
  }
}
