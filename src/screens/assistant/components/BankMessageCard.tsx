import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, ToggleSwitch } from '../../../components/ui'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import { matchCreditCardForObservation } from '../../../domain/inbox/cardMatch'
import { matchPocketForObservation } from '../../../domain/inbox/pocketMatch'
import type { EngineResult } from '../../../domain/inbox/types'
import { pocketDisplayLabel } from '../../../domain/pockets'
import { useFinancialState } from '../../../state/financialSelectors'
import { type InboxReceipt, useInboxActions } from '../../../state/inboxActions'
import {
  findRegisteredDuplicate,
  type MovementRecord,
  movementPartyKey,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from '../../../state/movementRegistry'
import { useTheme } from '../../../theme/tokens'
import {
  accountLabel,
  cardPaymentEffectCopy,
  cardPurchaseEffectCopy,
  cashEffectCopy,
  installmentsLabel,
  issuerLabel,
  reviewCopy,
  typeLabel,
  unmatchedCardPaymentCopy,
} from '../../inbox/bankCopy'

export interface BankMessageCardProps {
  result: EngineResult
  input: string
  onOpenSheet: () => void
}

function sourceIdFor(input: string): string {
  let hash = 0
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 31 + input.charCodeAt(index)) | 0
  }
  return `assistant-bank-${Math.abs(hash)}`
}

function duplicateCopy(record: MovementRecord): string {
  const origin =
    record.sourceKind === 'receipt' ? 'desde un comprobante' : 'desde otro mensaje de la bandeja'
  return `Este movimiento ya se registró ${origin} (${formatCOP(
    Math.abs(record.amount),
  )} · ${formatSpanishDate(record.occurredAtISO, 'short')}). Regístralo otra vez solo si es un movimiento distinto.`
}

/**
 * Assistant-side preview for a pasted bank message. It uses the same engine
 * draft and the same confirmation hook as AnalizarMensajeSheet, but stays in
 * the conversation so the user does not have to leave the chat.
 */
export function BankMessageCard({ result, input, onOpenSheet }: BankMessageCardProps) {
  const state = useFinancialState()
  const { confirm, confirmCardPurchase, confirmCardPayment, undo } = useInboxActions()
  const { colors, spacing, typography, fonts } = useTheme()

  const observation =
    result.status === 'accepted'
      ? result.observation
      : result.status === 'review'
        ? result.observation
        : undefined
  const draft =
    result.status === 'accepted'
      ? result.draft
      : result.status === 'review'
        ? result.draft
        : undefined

  const [affectsCashOverride, setAffectsCashOverride] = useState<boolean | null>(null)
  const [receipt, setReceipt] = useState<InboxReceipt | null>(null)
  const [duplicate, setDuplicate] = useState<MovementRecord | null>(null)
  const [error, setError] = useState('')
  const sourceId = sourceIdFor(input)

  // The pasted text is the identity of the preview: a new message resets the
  // local toggle, receipt and error even though the effect body only uses setters.
  // biome-ignore lint/correctness/useExhaustiveDependencies: input is the reset trigger
  useEffect(() => {
    setAffectsCashOverride(null)
    setReceipt(null)
    setDuplicate(null)
    setError('')
  }, [input])

  if (observation === undefined) return null

  const defaultAffectsCash = observation.occurredAtISO >= state.anchorDateISO
  const affectsCash = affectsCashOverride ?? defaultAffectsCash
  const matchedCard = matchCreditCardForObservation(state.debts, observation)
  const isCardPurchase =
    observation.type === 'purchase' &&
    observation.cardKind === 'credit' &&
    matchedCard !== undefined &&
    draft !== undefined
  const isCardPayment = observation.type === 'card_payment'
  const matchedPocket =
    !isCardPurchase && !isCardPayment
      ? matchPocketForObservation(state.pockets, observation)
      : undefined
  const installmentsTotal = observation.installmentsCount ?? 1
  const canConfirm =
    (isCardPayment && matchedCard !== undefined) || (!isCardPayment && draft !== undefined)
  const meta = [
    formatSpanishDate(observation.occurredAtISO, 'medium'),
    draft?.category !== undefined && draft.category !== '' ? draft.category : undefined,
    matchedCard !== undefined
      ? `${matchedCard.name}${matchedCard.cardLast4 !== undefined ? ` (*${matchedCard.cardLast4})` : ''}`
      : matchedPocket !== undefined
        ? pocketDisplayLabel(matchedPocket)
        : accountLabel(observation),
    isCardPurchase ? installmentsLabel(installmentsTotal) : undefined,
    observation.counterpartyAccount !== undefined
      ? `a cuenta *${observation.counterpartyAccount}`
      : undefined,
  ]
    .filter((part): part is string => part !== undefined)
    .join(' · ')

  const movementDetails = () => {
    const amount = observation.amount ?? draft?.amount
    const direction = observation.direction ?? (draft?.kind === 'income' ? 'income' : 'expense')
    const occurredAtISO = observation.occurredAtISO ?? draft?.startDateISO
    const party =
      observation.merchant ??
      observation.payer ??
      observation.location ??
      draft?.title ??
      matchedCard?.name
    const identity = result.status !== 'rejected' ? result.identity : undefined
    return {
      strongKey: identity?.strongKey,
      softKey: identity?.softKey,
      ...(amount !== undefined && Number.isFinite(amount)
        ? { amount: direction === 'income' ? Math.abs(amount) : -Math.abs(amount) }
        : {}),
      ...(occurredAtISO !== undefined ? { occurredAtISO } : {}),
      partyKey: movementPartyKey(party),
    }
  }

  const register = (allowDuplicate = false) => {
    if (!isCardPayment && draft === undefined) return
    if (isCardPayment && matchedCard === undefined) return
    const details = movementDetails()
    const duplicateRecord = findRegisteredDuplicate({
      ...details,
      excludeSource: { kind: 'inbox', id: sourceId },
    })
    if (duplicateRecord !== undefined && !allowDuplicate) {
      setDuplicate(duplicateRecord)
      setError('')
      return
    }

    const outcome =
      isCardPurchase && matchedCard !== undefined && draft !== undefined
        ? confirmCardPurchase(matchedCard.id, draft, installmentsTotal)
        : isCardPayment && matchedCard !== undefined
          ? confirmCardPayment(matchedCard.id, observation.amount, affectsCash)
          : confirm(
              matchedPocket !== undefined ? { ...draft!, pocketId: matchedPocket.id } : draft!,
              { affectsCash },
            )
    if (!outcome.ok) {
      setError(outcome.error ?? 'No se pudo registrar el movimiento.')
      return
    }
    if (details.amount !== undefined && details.occurredAtISO !== undefined) {
      recordRegisteredMovement({
        strongKey: details.strongKey,
        softKey: details.softKey,
        amount: details.amount,
        occurredAtISO: details.occurredAtISO,
        partyKey: details.partyKey,
        sourceKind: 'inbox',
        sourceId,
      })
    }
    setDuplicate(null)
    setReceipt(outcome.receipt ?? null)
    setError('')
  }

  const handleUndo = () => {
    if (receipt === null) return
    undo(receipt)
    removeRegisteredMovement('inbox', sourceId)
    setDuplicate(null)
    setReceipt(null)
    setError('')
  }

  return (
    <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={typography.labelMd.fontWeight}
        numberOfLines={1}
      >
        {`Mensaje de ${issuerLabel(observation.issuerId)} · ${typeLabel(observation.type)}`}
      </Text>

      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={2}
          layout={{ flexShrink: 1 }}
        >
          {draft?.title ??
            (isCardPayment && matchedCard !== undefined
              ? `Pago ${matchedCard.name}`
              : typeLabel(observation.type))}
        </Text>
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.headlineMd.fontSize}
          lineHeight={typography.headlineMd.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(observation.amount)}
        </Text>
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        fontWeight={typography.bodySm.fontWeight}
        lineHeight={typography.bodySm.lineHeight}
        numberOfLines={2}
      >
        {meta}
      </Text>

      {result.status === 'review' &&
      !(result.reason === 'card_payment' && matchedCard !== undefined) ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          {result.reason === 'card_payment' && matchedCard === undefined
            ? unmatchedCardPaymentCopy()
            : reviewCopy(result.reason)}
        </Text>
      ) : null}

      {error !== '' ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          {error}
        </Text>
      ) : null}

      {duplicate !== null ? (
        <View layout={{ gap: spacing.xs }}>
          <Badge label="Posible duplicado" tone="warning" size="sm" />
          <Text
            color={colors.error}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {duplicateCopy(duplicate)}
          </Text>
        </View>
      ) : null}

      {canConfirm && receipt === null ? (
        <View layout={{ gap: spacing.sm }}>
          {!isCardPurchase ? (
            <ToggleSwitch
              value={affectsCash}
              onValueChange={setAffectsCashOverride}
              label="Afectar saldo"
            />
          ) : null}
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {isCardPurchase && matchedCard !== undefined
              ? cardPurchaseEffectCopy(matchedCard.name, installmentsTotal)
              : isCardPayment && matchedCard !== undefined
                ? cardPaymentEffectCopy(matchedCard.name, affectsCash)
                : cashEffectCopy(observation?.direction, affectsCash)}
          </Text>
          <Button
            title={
              isCardPurchase && matchedCard !== undefined
                ? `Registrar en ${matchedCard.name} · ${installmentsLabel(installmentsTotal)}`
                : isCardPayment && matchedCard !== undefined
                  ? affectsCash
                    ? `Registrar pago a ${matchedCard.name}`
                    : 'Registrar pago (historial)'
                  : affectsCash
                    ? 'Registrar y pagar'
                    : 'Registrar solo historial'
            }
            variant="primary"
            size="sm"
            fullWidth
            onPress={() => register(false)}
          />
          {duplicate !== null ? (
            <Button
              title="Registrar de todos modos"
              variant="secondary"
              size="sm"
              fullWidth
              onPress={() => register(true)}
            />
          ) : null}
        </View>
      ) : null}

      {receipt !== null ? (
        <View layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {receipt.summary}
          </Text>
          <Button title="Deshacer" variant="secondary" size="sm" fullWidth onPress={handleUndo} />
        </View>
      ) : null}

      <Button
        title="Editar en hoja"
        variant="ghost"
        size="sm"
        accessibilityLabel="Editar mensaje en hoja"
        onPress={onOpenSheet}
        layout={{ alignSelf: 'flex-start' }}
      />
    </Card>
  )
}
