import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../../assets/icons'
import { Badge, Button, Card, ToggleSwitch } from '../../../components/ui'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import { matchCreditCardForObservation } from '../../../domain/inbox/cardMatch'
import { matchPocketForObservation } from '../../../domain/inbox/pocketMatch'
import type { EngineResult } from '../../../domain/inbox/types'
import { pocketDisplayLabel } from '../../../domain/pockets'
import { useFinancialState, useTodayISO } from '../../../state/financialSelectors'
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
import { isSimpleBankPreview, previewAmount } from './bankPreview'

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
  const todayISO = useTodayISO()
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
  const registered = useRef(false)
  const sourceId = sourceIdFor(input)

  // The pasted text is the identity of the preview: a new message resets the
  // local toggle, receipt and error even though the effect body only uses setters.
  // biome-ignore lint/correctness/useExhaustiveDependencies: input is the reset trigger
  useEffect(() => {
    registered.current = false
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
  const simple =
    canConfirm &&
    isSimpleBankPreview(result.status, observation, todayISO, state.anchorDateISO) &&
    affectsCashOverride === null &&
    receipt === null &&
    duplicate === null
  const income = observation.direction === 'income'
  const signedAmount = previewAmount(
    observation.amount,
    observation.currency,
    observation.direction,
  )
  const title =
    draft?.title ??
    (isCardPayment && matchedCard ? `Pago ${matchedCard.name}` : typeLabel(observation.type))
  const issuer = issuerLabel(observation.issuerId)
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
    if (registered.current) return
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
    registered.current = true
    setDuplicate(null)
    setReceipt(outcome.receipt ?? null)
    setError('')
  }

  const handleUndo = () => {
    if (receipt === null) return
    undo(receipt)
    registered.current = false
    removeRegisteredMovement('inbox', sourceId)
    setDuplicate(null)
    setReceipt(null)
    setError('')
  }

  const balanceReason =
    affectsCashOverride !== null && affectsCashOverride !== defaultAffectsCash
      ? ''
      : !defaultAffectsCash
        ? 'Es anterior a tu saldo inicial. '
        : observation.occurredAtISO === todayISO
          ? observation.dateSource === 'message'
            ? 'Ocurrió hoy. '
            : 'Usé la fecha de recepción de hoy. '
          : `Tu saldo inicial es del ${formatSpanishDate(state.anchorDateISO, 'medium')}. `
  const cashCopy =
    !affectsCash && defaultAffectsCash
      ? 'Solo se guardará en el historial. Tu saldo no cambiará.'
      : cashEffectCopy(observation.direction, affectsCash, matchedPocket?.name)

  return (
    <Card variant="low" padding={spacing.sm} layout={{ gap: spacing.sm }}>
      <Card
        variant="low"
        padding={0}
        layout={{ gap: spacing.xs, borderWidth: 0 }}
        onPress={simple ? () => register() : undefined}
        accessibilityLabel={
          simple
            ? `Registrar ${title} · ${signedAmount} · ${issuer}. ${meta}. ${cashCopy}`
            : undefined
        }
      >
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Icon
            name="bank"
            layout={{ width: 18, height: 18 }}
            resizeMode="contain"
            style={{ tintColor: colors.primary }}
          />
          <Text
            color={colors.primary}
            {...typography.labelMd}
            numberOfLines={2}
            layout={{ flex: 1 }}
          >
            {issuer.toUpperCase()}
          </Text>
          <Text
            color={income ? colors.primary : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            numberOfLines={1}
          >
            {signedAmount}
          </Text>
        </View>

        <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={2}>
          {title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={2}
        >
          {meta}
        </Text>
        {simple ? (
          <Text {...typography.labelMd} color={colors.primary}>
            Toca la tarjeta para registrar
          </Text>
        ) : null}
      </Card>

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

      {canConfirm && receipt === null && !simple ? (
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
                ? balanceReason + cardPaymentEffectCopy(matchedCard.name, affectsCash)
                : balanceReason + cashCopy}
          </Text>
          {duplicate === null ? (
            <Button
              title={
                isCardPurchase && matchedCard !== undefined
                  ? `Registrar en ${matchedCard.name} · ${installmentsLabel(installmentsTotal)}`
                  : isCardPayment && matchedCard !== undefined
                    ? affectsCash
                      ? `Registrar pago a ${matchedCard.name}`
                      : 'Registrar pago (historial)'
                    : affectsCash
                      ? income
                        ? 'Registrar y sumar al saldo'
                        : 'Registrar y descontar del saldo'
                      : 'Registrar solo historial'
              }
              variant="primary"
              size="sm"
              fullWidth
              onPress={() => register(false)}
            />
          ) : (
            <Button
              title="Registrar de todos modos"
              variant="secondary"
              size="sm"
              fullWidth
              onPress={() => register(true)}
            />
          )}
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

      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
        }}
      >
        {simple ? (
          <Button
            variant="ghost"
            size="sm"
            title="Afecta tu saldo"
            accessibilityLabel="Cambiar si afecta tu saldo"
            onPress={() => setAffectsCashOverride(affectsCash)}
          />
        ) : null}
        <Button
          title="Editar en hoja"
          variant="ghost"
          size="sm"
          accessibilityLabel="Editar mensaje en hoja"
          onPress={onOpenSheet}
          layout={{ alignSelf: 'flex-start' }}
        />
      </View>
    </Card>
  )
}
