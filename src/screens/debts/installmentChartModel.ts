import type { DebtScheduleRow } from '../../domain/types'

const PAGE_SIZE = 24

export function installmentPage(rows: readonly DebtScheduleRow[], index: number) {
  const selected = Math.max(0, Math.min(index, rows.length - 1))
  const start = Math.floor(selected / PAGE_SIZE) * PAGE_SIZE
  const visible = rows.slice(start, start + PAGE_SIZE)
  return {
    visible,
    start,
    selected,
    peak: Math.max(1, ...visible.map((row) => row.payment)),
    previous: start > 0 ? start - PAGE_SIZE : undefined,
    next: start + PAGE_SIZE < rows.length ? start + PAGE_SIZE : undefined,
  }
}

/** Only the paid portion of interest belongs inside the installment. */
export function installmentSplit(row: DebtScheduleRow) {
  const capital = Math.max(0, row.principal)
  const interest = Math.min(row.payment, row.interest)
  return { capital, interest, unpaid: row.interest - interest }
}
