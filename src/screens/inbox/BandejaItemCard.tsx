import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { Button, Card, EnteringView, ToggleSwitch } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { useDisclosureChevron } from '../../components/ui/useDisclosureChevron'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { matchCreditCardForObservation } from '../../domain/inbox/cardMatch'
import type { InboxItem } from '../../domain/inbox/inboxItem'
import { matchPocketForObservation } from '../../domain/inbox/pocketMatch'
import { bestReceivableMatch } from '../../domain/inbox/receivableMatch'
import type { TransactionObservation } from '../../domain/inbox/types'
import { pocketDisplayLabel } from '../../domain/pockets'
import { receivableRemainingAmount } from '../../domain/receivable'
import type { Debt, Pocket, Receivable } from '../../domain/types'
import type { InboxConfirmOptions } from '../../state/InboxStore'
import { useTheme } from '../../theme/tokens'
import {
  accountLabel,
  bankReviewState,
  cardPaymentEffectCopy,
  cardPurchaseEffectCopy,
  cashEffectCopy,
  installmentsLabel,
  issuerLabel,
  receivableCollectionEffectCopy,
  registeredCashCopy,
  registeredEffectLabel,
  registerLabel,
  reviewCopy,
  reviewLabel,
  typeLabel,
  unmatchedCardPaymentCopy,
} from './bankCopy'
import { DuplicateConfirmation } from './DuplicateConfirmation'
import { ReceivableLinkPicker } from './ReceivableLinkPicker'

export interface BandejaItemCardProps {
  cashChoice?: boolean
  setCashChoice: (choice: boolean) => void
  item: InboxItem
  anchorDateISO: string
  debts: readonly Debt[]
  /** Pockets for account matching, passed by the parent sheet. */
  pockets: readonly Pocket[]
  /** Receivables for linking incoming transfers to pending accounts. */
  receivables: readonly Receivable[]
  onConfirm: (itemId: string, options: InboxConfirmOptions) => void
  onEdit?: () => void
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

type TileTone = 'income' | 'debt' | 'neutral'

/** Icon tile by transaction type, following the Hoy inbox card: the glyph
 * carries the type so the header needs no type label. */
function TypeTile({ icon, tone }: { icon: IconName; tone: TileTone }) {
  const { colors, radii } = useTheme()
  const background =
    tone === 'income'
      ? colors.primaryContainer
      : tone === 'debt'
        ? colors.tertiaryContainer
        : colors.surfaceContainer
  const tint =
    tone === 'income' ? colors.primary : tone === 'debt' ? colors.tertiary : colors.onSurfaceVariant
  return (
    <View
      layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      style={{ background, cornerRadius: radii.lg }}
    >
      <Icon name={icon} layout={{ width: 22, height: 22 }} style={{ tintColor: tint }} />
    </View>
  )
}

/** Tile + one-line caption (issuer · date) on the left, amount protagonist on the right. */
function ItemHeader({
  observation,
  icon,
  tone,
}: {
  observation: TransactionObservation | undefined
  icon: IconName
  tone: TileTone
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const caption =
    observation !== undefined
      ? `${issuerLabel(observation.issuerId)} · ${formatSpanishDate(observation.occurredAtISO, 'medium')}`
      : 'Mensaje bancario'
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <TypeTile icon={icon} tone={tone} />
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        fontWeight={typography.bodySm.fontWeight}
        lineHeight={typography.bodySm.lineHeight}
        numberOfLines={2}
        layout={{ flex: 1 }}
      >
        {caption}
      </Text>
      {observation !== undefined ? (
        <Text
          color={observation.direction === 'income' ? colors.primary : colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.headlineMd.fontSize}
          lineHeight={typography.headlineMd.lineHeight}
          fontWeight={typography.headlineMd.fontWeight}
          numberOfLines={1}
        >
          {observation.currency === 'COP' ? formatCOP(observation.amount) : 'Otra moneda'}
        </Text>
      ) : null}
    </View>
  )
}

/** Short warning chip; the full review copy expands in place like AdvancedOptions. */
function ReviewChip({ label, detail }: { label: string; detail: string }) {
  const { colors, radii, spacing, typography } = useTheme()
  const [expanded, setExpanded] = useState(false)
  const chevronRef = useRef<ViewRef | null>(null)
  const toggle = () => setExpanded((value) => !value)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: toggle, pressedScale: 0.96 })
  useAccessibility(
    viewRef,
    `${label}. ${detail} ${expanded ? 'Contraer detalle.' : 'Ver detalle.'}`,
    'button',
    true,
    expanded,
    toggle,
  )
  useDisclosureChevron(chevronRef, expanded)

  return (
    <View layout={{ gap: spacing.xs }}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          alignSelf: 'flex-start',
          minHeight: 44,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs,
        }}
        style={{ background: colors.warningContainer, cornerRadius: radii.full }}
      >
        <Icon
          name="alert"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.onWarningContainer }}
        />
        <Text
          color={colors.onWarningContainer}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
          numberOfLines={1}
        >
          {label}
        </Text>
        <View ref={chevronRef} layout={{ width: 12, height: 12 }}>
          <Icon
            name="arrow"
            resizeMode="contain"
            layout={{ width: 12, height: 12 }}
            style={{ tintColor: colors.onWarningContainer }}
          />
        </View>
      </View>

      {expanded ? (
        <EnteringView>
          <View
            layout={{ padding: spacing.md }}
            style={{ background: colors.warningContainer, cornerRadius: radii.md }}
          >
            <Text
              color={colors.onWarningContainer}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {detail}
            </Text>
          </View>
        </EnteringView>
      ) : null}
    </View>
  )
}

export function BandejaItemCard({
  cashChoice,
  setCashChoice,
  item,
  anchorDateISO,
  debts,
  pockets,
  receivables,
  onConfirm,
  onEdit,
  onIgnore,
  onUndo,
}: BandejaItemCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const [linkedReceivableId, setLinkedReceivableId] = useState<string | undefined>(undefined)
  const result = item.result
  const observation =
    result.status === 'accepted' || result.status === 'review' ? result.observation : undefined
  const draft =
    result.status === 'accepted' || result.status === 'review' ? result.draft : undefined
  const reviewReason =
    observation && observation.currency !== 'COP'
      ? 'foreign_currency'
      : result.status === 'review'
        ? result.reason
        : undefined
  const affectsCash =
    cashChoice ?? (observation === undefined || observation.occurredAtISO >= anchorDateISO)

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
  const pendingReceivables = receivables.filter(
    (entry) => !entry.collected && receivableRemainingAmount(entry) > 0,
  )
  const canLinkReceivable =
    observation !== undefined &&
    observation.direction === 'income' &&
    observation.currency === 'COP' &&
    !isCardPurchase &&
    !isCardPayment &&
    pendingReceivables.length > 0
  const suggestedReceivable = canLinkReceivable
    ? bestReceivableMatch(pendingReceivables, observation)
    : undefined
  const linkedReceivable = canLinkReceivable
    ? pendingReceivables.find((entry) => entry.id === linkedReceivableId)
    : undefined
  const linkedRemaining = linkedReceivable ? receivableRemainingAmount(linkedReceivable) : 0
  const linkedApplied = linkedReceivable
    ? Math.min(Math.round(observation?.amount ?? 0), linkedRemaining)
    : 0
  const linkedRemainingAfter = Math.max(0, linkedRemaining - linkedApplied)
  const installmentsTotal = observation?.installmentsCount ?? 1

  const title =
    draft?.title ??
    observation?.merchant ??
    (isCardPayment && matchedCard !== undefined
      ? `Pago ${matchedCard.name}`
      : observation !== undefined
        ? typeLabel(observation.type)
        : 'Mensaje bancario')

  const tileIcon: IconName =
    observation === undefined
      ? 'mail'
      : observation.type === 'income' || observation.type === 'refund'
        ? 'arrowUp'
        : observation.type === 'card_payment'
          ? 'debts'
          : observation.type === 'transfer_in' || observation.type === 'transfer_out'
            ? 'transfer'
            : observation.type === 'withdrawal'
              ? 'bank'
              : isCardPurchase
                ? 'debts'
                : 'receipt'
  const tileTone: TileTone =
    observation?.direction === 'income'
      ? 'income'
      : isCardPurchase || isCardPayment
        ? 'debt'
        : 'neutral'

  // Issuer and date live in the header caption; the meta line keeps only what
  // the title does not already say (counterparty included).
  const counterpartyAccount = observation?.counterpartyAccount
  // Account/card first, then installments and counterparty; category last so
  // truncation drops it before the identifying data.
  const meta = [
    matchedCard !== undefined
      ? `${matchedCard.name}${matchedCard.cardLast4 !== undefined ? ` (*${matchedCard.cardLast4})` : ''}`
      : observation !== undefined
        ? matchedPocket !== undefined
          ? pocketDisplayLabel(matchedPocket)
          : accountLabel(observation)
        : undefined,
    isCardPurchase ? installmentsLabel(installmentsTotal) : undefined,
    counterpartyAccount !== undefined && !title.includes(`*${counterpartyAccount}`)
      ? `a cuenta *${counterpartyAccount}`
      : undefined,
    draft?.category !== undefined && draft.category !== '' ? draft.category : undefined,
  ].filter((part): part is string => part !== undefined)

  if (item.status === 'registered') {
    return (
      <EnteringView key={item.status}>
        <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <ItemHeader observation={observation} icon={tileIcon} tone={tileTone} />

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
                gap: spacing.xs,
                flexShrink: 1,
              }}
            >
              <Icon
                name="check"
                layout={{ width: 14, height: 14 }}
                style={{ tintColor: colors.primary }}
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
                numberOfLines={1}
              >
                {registeredEffectLabel(
                  observation?.direction,
                  item.registration?.affectsCash,
                  item.registration?.kind,
                  matchedPocket?.name,
                )}
              </Text>
            </View>
            <Button
              title="Deshacer"
              variant="ghost"
              size="sm"
              accessibilityLabel={`Deshacer ${title}. ${registeredCashCopy(observation?.direction, item.registration?.affectsCash, item.registration?.kind, matchedPocket?.name)}`}
              onPress={() => onUndo(item.id)}
            />
          </View>
        </Card>
      </EnteringView>
    )
  }

  const reviewState = bankReviewState(result, matchedCard !== undefined)
  const needsAmount = reviewState === 'chooseAmount'
  const canConfirm = reviewState === 'ready'

  const confirmOptions = (allowDuplicate: boolean): InboxConfirmOptions => {
    if (isCardPurchase && matchedCard !== undefined) {
      return {
        affectsCash: false,
        allowDuplicate,
        displayedResult: result,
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
        displayedResult: result,
        cardPayment: {
          debtId: matchedCard.id,
        },
      }
    }
    return {
      affectsCash,
      allowDuplicate,
      displayedResult: result,
      ...(matchedPocket !== undefined ? { pocketId: matchedPocket.id } : {}),
      ...(linkedReceivable !== undefined
        ? { receivableCollection: { receivableId: linkedReceivable.id } }
        : {}),
    }
  }

  const confirmButtonTitle = registerLabel(
    observation?.direction,
    affectsCash,
    isCardPurchase,
    isCardPayment,
    linkedReceivable !== undefined ? { settled: linkedRemainingAfter === 0 } : undefined,
  )

  // The long effect copy stays available to assistive tech; visually the
  // affect row shows only the destination/state subtitle.
  const effectLongCopy =
    isCardPurchase && matchedCard !== undefined
      ? cardPurchaseEffectCopy(matchedCard.name, installmentsTotal)
      : isCardPayment && matchedCard !== undefined
        ? cardPaymentEffectCopy(matchedCard.name, affectsCash)
        : linkedReceivable !== undefined
          ? receivableCollectionEffectCopy(
              linkedReceivable.debtor,
              linkedApplied,
              linkedRemainingAfter,
              affectsCash,
              matchedPocket?.name,
            )
          : cashEffectCopy(
              observation?.direction,
              affectsCash,
              observation?.amount ?? 0,
              matchedPocket?.name,
            )
  const destination = matchedPocket ? `«${matchedPocket.name}»` : 'tu bolsillo operativo'
  const affectSubtitle =
    !affectsCash || !observation
      ? 'Solo historial · tu saldo no cambia'
      : linkedReceivable !== undefined
        ? `Suma ${formatCOP(linkedApplied)} a ${destination}`
        : observation.direction === 'income'
          ? `Suma ${formatCOP(observation.amount)} a ${destination}`
          : `Descuenta ${formatCOP(observation.amount)} de ${destination}`

  const showReviewWarning =
    reviewReason !== undefined && !(reviewReason === 'card_payment' && matchedCard !== undefined)
  const unmatchedCard = reviewReason === 'card_payment' && matchedCard === undefined
  const reviewDetail = unmatchedCard
    ? unmatchedCardPaymentCopy()
    : reviewReason !== undefined
      ? reviewCopy(reviewReason)
      : ''

  return (
    <EnteringView key={item.status}>
      <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
        <ItemHeader observation={observation} icon={tileIcon} tone={tileTone} />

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
            numberOfLines={1}
          >
            {meta.join(' · ')}
          </Text>
        ) : null}

        {showReviewWarning ? (
          <ReviewChip
            label={unmatchedCard ? 'Tarjeta no encontrada' : reviewLabel(reviewReason)}
            detail={reviewDetail}
          />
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
          <View
            layout={{ gap: spacing.xxs, padding: spacing.md }}
            style={{ background: colors.warningContainer, cornerRadius: radii.md }}
          >
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Icon
                name="alert"
                layout={{ width: 14, height: 14 }}
                style={{ tintColor: colors.onWarningContainer }}
              />
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
                numberOfLines={1}
              >
                Posible duplicado
              </Text>
            </View>
            <Text
              color={colors.onWarningContainer}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {duplicateCopy(item.duplicateOf)}
            </Text>
          </View>
        ) : null}

        <View layout={{ gap: spacing.sm }}>
          {canConfirm && canLinkReceivable && observation !== undefined ? (
            <ReceivableLinkPicker
              pendingReceivables={pendingReceivables}
              suggested={suggestedReceivable}
              selectedReceivableId={linkedReceivable?.id}
              onSelect={setLinkedReceivableId}
              amount={observation.amount}
            />
          ) : null}

          {canConfirm && !isCardPurchase ? (
            <View layout={{ gap: spacing.sm }}>
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Icon
                  name="wallet"
                  layout={{ width: 20, height: 20 }}
                  style={{ tintColor: colors.onSurfaceVariant }}
                />
                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <ToggleSwitch
                    value={affectsCash}
                    onValueChange={setCashChoice}
                    label="Afectar saldo"
                    accessibilityLabel={`Afectar saldo. ${effectLongCopy}`}
                  />
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    fontWeight={typography.bodySm.fontWeight}
                    lineHeight={typography.bodySm.lineHeight}
                    numberOfLines={2}
                  >
                    {affectSubtitle}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          {reviewState !== 'blocked' && onEdit ? (
            <Button
              title={needsAmount ? 'Elegir monto' : 'Editar datos'}
              variant={needsAmount ? 'primary' : 'ghost'}
              fullWidth
              onPress={onEdit}
            />
          ) : null}
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Button
              title="Ignorar"
              variant={item.duplicateOf ? 'tonal' : 'secondary'}
              layout={canConfirm && !item.duplicateOf ? undefined : { flex: 1 }}
              onPress={() => onIgnore(item.id)}
            />
            {canConfirm && !item.duplicateOf ? (
              <Button
                title={confirmButtonTitle}
                accessibilityLabel={`${confirmButtonTitle}. ${effectLongCopy}`}
                variant="primary"
                size="sm"
                layout={{ flex: 3 }}
                onPress={() => onConfirm(item.id, confirmOptions(false))}
              />
            ) : null}
          </View>

          {canConfirm && observation && item.duplicateOf !== undefined ? (
            <DuplicateConfirmation
              key={JSON.stringify([
                item.id,
                item.duplicateOf,
                observation.amount,
                observation.occurredAtISO,
                matchedCard?.id,
                matchedPocket?.id,
                effectLongCopy,
              ])}
              amount={observation.amount}
              effect={effectLongCopy}
              onConfirm={() => onConfirm(item.id, confirmOptions(true))}
            />
          ) : null}
        </View>
      </Card>
    </EnteringView>
  )
}
