import { useSyncExternalStore } from 'react'
import { formatCOP } from '../../domain/format'

export interface ReceivableNotice {
  id: string
  debtorKey: string
  message: string
}

let current: ReceivableNotice | null = null
let sequence = 0
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function receivableCollectionNoticeMessage(amount: number, affectsCash: boolean): string {
  return `Cobro registrado · ${formatCOP(amount)} ${affectsCash ? 'a la cuenta operativa' : 'sin sumar al saldo'}`
}

export function publishReceivableCollectionNotice(
  debtorKey: string,
  amount: number,
  affectsCash: boolean,
): void {
  sequence += 1
  current = {
    id: `receivable-notice-${sequence}`,
    debtorKey,
    message: receivableCollectionNoticeMessage(amount, affectsCash),
  }
  emit()
}

export function dismissReceivableNotice(): void {
  if (current === null) return
  current = null
  emit()
}

export function clearReceivableNoticeForDebtor(debtorKey: string): void {
  if (current?.debtorKey !== debtorKey) return
  current = null
  emit()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): ReceivableNotice | null {
  return current
}

export function useReceivableNotice(debtorKey: string): ReceivableNotice | null {
  const notice = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return notice && notice.debtorKey === debtorKey ? notice : null
}
