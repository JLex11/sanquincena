import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { AnimatedBadge, Badge, Button, Card, EnteringView, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { matchCreditCardForObservation } from '../../domain/inbox/cardMatch'
import type { InboxItem } from '../../domain/inbox/inboxItem'
import { matchPocketForObservation } from '../../domain/inbox/pocketMatch'
import { pocketDisplayLabel } from '../../domain/pockets'
import type { Debt, Pocket } from '../../domain/types'
import type { InboxConfirmOptions } from '../../state/InboxStore'
import { useTheme } from '../../theme/tokens'
import {
  accountLabel,
  cardPaymentEffectCopy,
  cardPurchaseEffectCopy,
  cashEffectCopy,
  installmentsLabel,
  issuerLabel,
  registeredCashCopy,
  reviewCopy,
  typeLabel,
  unmatchedCardPaymentCopy,
} from './bankCopy'

export interface BandejaItemCardProps {
  item: InboxItem
  anchorDateISO: string
  debts: readonly Debt[]
  /** Pockets for account matching, passed by the parent sheet. */
  pockets: readonly Pocket[]
  onConfirm: (itemId: string, options: InboxConfirmOptions) => void
  onIgnore: (itemId: string) => void
  onUndo: (itemId: string) => void
}

function duplicateCopy(duplicate: NonNullable<InboxItem['duplicateOf']>): string {
  const origin =
    duplicate.kind === 'receipt'
      ? 'un comprobante'
      : duplicate.kind === 'inbox'
        ? 'otro mensaje de la bandeja'
        : 'otro movimiento'
  const detail = duplicate.label !== undefined ? ` (${duplicate.label})` : ''
  return `Este movimiento ya se registró desde ${origin}${detail}. Revísalo para no contarlo dos veces.`
}

export function BandejaItemCard({
  item,
  anchorDateISO,
  debts,
  pockets,
  onConfirm,
  onIgnore,
  onUndo,
}: BandejaItemCardProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const result = item.result
  const observation =
    result.status === 'accepted' || result.status === 'review' ? result.observation : undefined
  const draft =
    result.status === 'accepted' || result.status === 'review' ? result.draft : undefined
  const reviewReason = result.status === 'review' ? result.reason : undefined
  const [affectsCash, setAffectsCash] = useState(
    () => observation === undefined || observation.occurredAtISO >= anchorDateISO,
  )
  const occurredAtISO = observation?.occurredAtISO

  // A merged message can change its date, and reconciling moves the anchor.
  // Keep the suggested cash effect in sync without discarding a manual choice
  // when nothing about the item changed.
  useEffect(() => {
    if (occurredAtISO === undefined) return
    setAffectsCash(occurredAtISO >= anchorDateISO)
  }, [anchorDateISO, occurredAtISO])

  const matchedCard = matchCreditCardForObservation(debts, observation)
  const isCardPurchase =
    observation !== undefined &&
    observation.type === 'purchase' &&
    observation.cardKind === 'credit' &&
    matchedCard !== undefined &&
    draft !== undefined
  const isCardPayment = observation !== undefined && observation.type === 'card_payment'
  const matchedPocket =
    !isCardPurchase && !isCardPayment ? matchPocketForObservation(pockets, observation) : undefined
  const installmentsTotal = observation?.installmentsCount ?? 1

  const title =
    draft?.title ??
    observation?.merchant ??
    (isCardPayment && matchedCard !== undefined
      ? `Pago ${matchedCard.name}`
      : observation !== undefined
        ? typeLabel(observation.type)
        : 'Mensaje bancario')

  const meta = [
    observation !== undefined ? issuerLabel(observation.issuerId) : undefined,
    observation !== undefined ? formatSpanishDate(observation.occurredAtISO, 'medium') : undefined,
    draft?.category !== undefined && draft.category !== '' ? draft.category : undefined,
    matchedCard !== undefined
      ? `${matchedCard.name}${matchedCard.cardLast4 !== undefined ? ` (*${matchedCard.cardLast4})` : ''}`
      : observation !== undefined
        ? matchedPocket !== undefined
          ? pocketDisplayLabel(matchedPocket)
          : accountLabel(observation)
        : undefined,
    isCardPurchase ? installmentsLabel(installmentsTotal) : undefined,
    observation?.counterpartyAccount !== undefined
      ? `a cuenta *${observation.counterpartyAccount}`
      : undefined,
  ].filter((part): part is string => part !== undefined)

  if (item.status === 'registered') {
    return (
      <EnteringView key={item.status}>
        <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <AnimatedBadge enterOnMount={false} label="Registrado" tone="primary" size="sm" />
            {observation !== undefined ? (
              <Text
                color={
                  observation.direction === 'income' ? colors.primary : colors.onSurfaceVariant
                }
                font={fonts.tabularRegular}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                numberOfLines={1}
              >
                {formatCOP(observation.amount)}
              </Text>
            ) : null}
          </View>

          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={2}
          >
            {title}
          </Text>

          {meta.length > 0 ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={2}
            >
              {meta.join(' · ')}
            </Text>
          ) : null}

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {registeredCashCopy(
              observation?.direction,
              item.registration?.affectsCash,
              item.registration?.kind,
            )}
          </Text>

          <Button title="Deshacer" variant="secondary" fullWidth onPress={() => onUndo(item.id)} />
        </Card>
      </EnteringView>
    )
  }

  const canConfirm =
    observation !== undefined &&
    ((isCardPayment && matchedCard !== undefined) || (!isCardPayment && draft !== undefined))

  const confirmOptions = (allowDuplicate: boolean): InboxConfirmOptions => {
    if (isCardPurchase && matchedCard !== undefined) {
      return {
        affectsCash: false,
        allowDuplicate,
        cardPurchase: {
          debtId: matchedCard.id,
          installmentsTotal,
        },
      }
    }
    if (isCardPayment && matchedCard !== undefined) {
      return {
        affectsCash,
        allowDuplicate,
        cardPayment: {
          debtId: matchedCard.id,
        },
      }
    }
    return {
      affectsCash,
      allowDuplicate,
      ...(matchedPocket !== undefined ? { pocketId: matchedPocket.id } : {}),
    }
  }

  const confirmButtonTitle =
    isCardPurchase && matchedCard !== undefined
      ? `Registrar en ${matchedCard.name} · ${installmentsLabel(installmentsTotal)}`
      : isCardPayment && matchedCard !== undefined
        ? affectsCash
          ? `Registrar pago a ${matchedCard.name}`
          : 'Registrar pago (historial)'
        : affectsCash
          ? 'Registrar y pagar'
          : 'Registrar solo historial'

  const showReviewWarning =
    reviewReason !== undefined && !(reviewReason === 'card_payment' && matchedCard !== undefined)

  return (
    <EnteringView key={item.status}>
      <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: spacing.xs,
            }}
          >
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              {observation !== undefined ? typeLabel(observation.type) : 'Mensaje'}
            </Text>
            <AnimatedBadge
              visible={reviewReason !== undefined}
              enterOnMount={false}
              label="Revisar"
              tone="warning"
              size="sm"
            />
          </View>

          {observation !== undefined ? (
            <Text
              color={observation.direction === 'income' ? colors.primary : colors.onSurface}
              font={fonts.tabularRegular}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
              numberOfLines={1}
            >
              {formatCOP(observation.amount)}
            </Text>
          ) : null}
        </View>

        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={2}
        >
          {title}
        </Text>

        {meta.length > 0 ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
            numberOfLines={2}
          >
            {meta.join(' · ')}
          </Text>
        ) : null}

        {showReviewWarning ? (
          <Text
            color={colors.error}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {reviewReason === 'card_payment' && matchedCard === undefined
              ? unmatchedCardPaymentCopy()
              : reviewCopy(reviewReason)}
          </Text>
        ) : null}

        {item.error !== undefined ? (
          <Text
            color={colors.error}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {item.error}
          </Text>
        ) : null}

        {item.duplicateOf !== undefined ? (
          <View layout={{ gap: spacing.xs }}>
            <Badge label="Posible duplicado" tone="warning" size="sm" />
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {duplicateCopy(item.duplicateOf)}
            </Text>
          </View>
        ) : null}

        {canConfirm ? (
          <View layout={{ gap: spacing.sm }}>
            {!isCardPurchase ? (
              <ToggleSwitch
                value={affectsCash}
                onValueChange={setAffectsCash}
                label="Afectar saldo"
                accessibilityLabel={`Afectar saldo al registrar ${title}`}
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
              title={confirmButtonTitle}
              variant="primary"
              fullWidth
              onPress={() => onConfirm(item.id, confirmOptions(false))}
            />
            {item.duplicateOf !== undefined ? (
              <Button
                title="Registrar de todos modos"
                variant="secondary"
                fullWidth
                onPress={() => onConfirm(item.id, confirmOptions(true))}
              />
            ) : null}
          </View>
        ) : null}

        <Button title="Ignorar" variant="secondary" fullWidth onPress={() => onIgnore(item.id)} />
      </Card>
    </EnteringView>
  )
}
