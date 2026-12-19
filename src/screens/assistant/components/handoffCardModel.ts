import { resolveHandoff } from '../../../domain/assistantViews'
import type { ChatHandoff } from '../../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import { OPERATING_POCKET_ID } from '../../../domain/pockets'
import type { PocketId } from '../../../domain/types'

export type HandoffCardPocket = { id: PocketId; name: string; balance: number }

export type HandoffCardKind = 'debt' | 'receivable' | 'transfer'

export interface HandoffCardModel {
  kind: HandoffCardKind
  amount?: number
  from: PocketId
  fromLabel: string
  destinations: readonly HandoffCardPocket[]
  to?: HandoffCardPocket
  canConfirm: boolean
  direction: string
  caption: string
  debtor?: string
  openAccessibilityLabel: string
}

export function handoffCardModel(
  handoff: ChatHandoff,
  options: {
    pockets?: readonly HandoffCardPocket[]
    destinationPocketId?: PocketId
    canConfirm?: boolean
  } = {},
): HandoffCardModel | undefined {
  const { pockets = [], destinationPocketId, canConfirm: hasConfirm = false } = options
  const resolved = resolveHandoff(handoff)
  if (resolved === undefined) return undefined
  const transfer = resolved.id === 'handoff.transfer_pockets' ? resolved.handoff : undefined
  const debt = resolved.id === 'handoff.create_debt' ? resolved.handoff.prefill : undefined
  const receivable =
    resolved.id === 'handoff.create_receivable' ? resolved.handoff.prefill : undefined
  const kind: HandoffCardKind =
    resolved.id === 'handoff.transfer_pockets'
      ? 'transfer'
      : resolved.id === 'handoff.create_debt'
        ? 'debt'
        : 'receivable'
  const amount = debt?.balance ?? receivable?.amount ?? transfer?.prefill.amount
  const from = transfer?.prefill.from ?? OPERATING_POCKET_ID
  const fromLabel =
    pockets.find((pocket) => pocket.id === from)?.name ??
    (from === OPERATING_POCKET_ID ? 'Operativa' : 'Origen no disponible')
  const destinations = pockets.filter((pocket) => pocket.id !== from)
  const to = destinations.find(
    (pocket) => pocket.id === (destinationPocketId ?? transfer?.prefill.to),
  )
  const canConfirm =
    kind === 'transfer' && to !== undefined && amount !== undefined && amount > 0 && hasConfirm
  const direction = `${fromLabel} → ${to?.name ?? 'Elige un destino'}`
  const detail = debt
    ? [
        debt.name,
        debt.monthlyPayment !== undefined ? `${formatCOP(debt.monthlyPayment)} al mes` : undefined,
      ]
    : [
        receivable?.title,
        receivable?.expectedDateISO
          ? formatSpanishDate(receivable.expectedDateISO, 'medium')
          : undefined,
      ]
  const caption = detail.filter((value): value is string => Boolean(value)).join(' · ')
  const openAccessibilityLabel = `Abrir formulario: ${
    kind === 'transfer' && amount !== undefined
      ? `Transferencia ${formatCOP(amount)} · ${direction}`
      : handoff.label
  }`
  return {
    kind,
    ...(amount !== undefined ? { amount } : {}),
    from,
    fromLabel,
    destinations,
    ...(to !== undefined ? { to } : {}),
    canConfirm,
    direction,
    caption,
    ...(receivable?.debtor !== undefined ? { debtor: receivable.debtor } : {}),
    openAccessibilityLabel,
  }
}
