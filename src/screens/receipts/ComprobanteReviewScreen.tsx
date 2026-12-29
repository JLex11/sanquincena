import {
  Image,
  ScrollView,
  ScrollViewContent,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { Icon } from '../../assets/icons'
import {
  AdvancedOptions,
  Button,
  EnteringView,
  InlineNotice,
  SheetHeader,
  ToggleSwitch,
  useAppKeyboardInset,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { AllocationTotal } from '../../components/ui/AllocationRow'
import { captureHistory } from '../../domain/captureHistory'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { matchCreditCardForObservation } from '../../domain/inbox/cardMatch'
import { matchPocketForObservation } from '../../domain/inbox/pocketMatch'
import { getLedger } from '../../domain/ledger'
import { activePockets, OPERATING_POCKET_ID } from '../../domain/pockets'
import { withConfirmedDraft } from '../../domain/receipt/confirm'
import { reviewReceipt } from '../../domain/receipt/confirmationSafety'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useReceipts } from '../../state/ReceiptStore'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { useTheme } from '../../theme/tokens'
import { cardPaymentEffectCopy, cardPurchaseEffectCopy, cashEffectCopy } from '../inbox/bankCopy'
import { ReviewCashImpactBlock } from '../inbox/ReviewCashImpactBlock'
import { ReviewCalendar, ReviewFields, useReview } from './ReviewFields'
import { receiptReasonCopy } from './receiptCopy'
import { receiptLayout } from './receiptLayout'
import { confirmedDraft } from './reviewValues'
import { useReceiptImage } from './useReceiptImage'

export interface ComprobanteReviewScreenProps {
  navigation: StackNavigationProp<RootStackParamList>
  route: ScreenRouteProp<RootStackParamList, 'ComprobanteReview' | 'ComprobanteReviewSheet'>
}

function amountLabel(amount: number | undefined): string {
  return amount !== undefined && amount > 0 ? formatCOP(amount) : 'Sin monto'
}

function statusTitle(item: ReceiptItem): string {
  switch (item.status) {
    case 'registered':
      return 'Comprobante registrado'
    case 'failed':
      return 'No pudimos leer el comprobante'
    case 'queued':
    case 'processing':
      return 'Leyendo comprobante…'
    case 'review':
      return 'Revisar comprobante'
    case 'ignored':
      return 'Comprobante ignorado'
  }
}

export function ComprobanteReviewScreen({ navigation, route }: ComprobanteReviewScreenProps) {
  return <ReviewItem key={route.params.itemId} navigation={navigation} route={route} />
}

function ReviewItem({ navigation, route }: ComprobanteReviewScreenProps) {
  const { items, confirm, ignore, undo, retry } = useReceipts()
  const { items: inboxItems } = useInbox()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const { split, previewWidth, compactPreview } = receiptLayout(layout)
  const safeWidth = layout.adaptive ? { paddingLeft: insets.left, paddingRight: insets.right } : {}
  const measuredKeyboard = useKeyboardInset()
  const appKeyboard = useAppKeyboardInset()

  const item = items.find((entry) => entry.id === route.params.itemId)
  const analysis = item?.analysis
  const observation =
    analysis?.status === 'accepted' || analysis?.status === 'review'
      ? analysis.observation
      : undefined
  const draft =
    analysis?.status === 'accepted' || analysis?.status === 'review' ? analysis.draft : undefined
  const receiptCardKind =
    observation?.paymentMethod === 'Tarjeta crédito'
      ? 'credit'
      : observation?.paymentMethod === 'Tarjeta débito'
        ? 'debit'
        : undefined
  const matchedCard =
    observation !== undefined
      ? matchCreditCardForObservation(state.debts, {
          accountLast4: observation.cardLast4,
          cardKind: receiptCardKind,
          type: observation.kind,
        })
      : undefined
  // Receipts map the account ending to cardLast4. A matched pocket only
  // applies outside card flows: card payments and credit-card purchases keep
  // their card handling (canUseCardPurchase/canUseCardPayment below).
  const matchedPocket =
    observation?.kind !== 'card_payment' &&
    !(
      observation?.kind === 'purchase' &&
      observation?.paymentMethod === 'Tarjeta crédito' &&
      matchedCard !== undefined
    )
      ? matchPocketForObservation(state.pockets, {
          accountLast4: observation?.accountLast4,
          accountLast4Provenance: 'account',
        })
      : undefined
  const preview = useReceiptImage(item?.pageFileNames[0])
  const pageCount = item?.pageFileNames.length ?? 0
  const reason =
    item?.status === 'review' && analysis?.status === 'review' ? analysis.reason : undefined

  const review = useReview(
    {
      kind: draft?.kind ?? (observation?.direction === 'income' ? 'income' : 'expense'),
      title: draft?.title ?? observation?.merchant ?? '',
      amount: draft?.amount ?? observation?.amount ?? 0,
      date: draft?.startDateISO ?? observation?.occurredAtISO ?? todayISO,
      category: draft?.category ?? observation?.category ?? '',
      pocketId: matchedPocket?.id ?? draft?.pocketId ?? OPERATING_POCKET_ID,
    },
    state.anchorDateISO,
    undefined,
    item?.status === 'review' &&
      observation?.kind === 'purchase' &&
      observation.currency === 'COP' &&
      receiptCardKind !== 'credit'
      ? (title) => {
          const hint = captureHistory(state, todayISO).match(title)
          return {
            category: hint?.category,
            pocketId: observation.accountLast4 ? undefined : hint?.pocketId,
          }
        }
      : undefined,
  )
  const { values, edits, edit, errors, setErrors, showCalendar, setShowCalendar, titleInputRef } =
    review
  const { kind, title, amount, date, category, pocketId, affectsCash, useMatchedCard } = values
  const resolved =
    reason === 'duplicate_suspected' ||
    (reason === 'merchant_missing' && edits.title?.trim()) ||
    (reason === 'direction_unknown' && edits.kind) ||
    (reason === 'future_date' && edits.date && edits.date <= todayISO) ||
    ((reason === 'total_ambiguous' ||
      reason === 'ambiguous_amount' ||
      reason === 'total_missing') &&
      edits.amount &&
      edits.amount > 0)

  useLayoutEffect(() => {
    // Con el teclado abierto, el primer Back lo esconde (como en la sheet);
    // el calendario solo recibe el gesto/back con el teclado ya cerrado.
    navigation.setOptions({
      onAndroidBackPress:
        showCalendar && measuredKeyboard <= 0 && appKeyboard <= 0
          ? () => setShowCalendar(false)
          : undefined,
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [navigation, showCalendar, setShowCalendar, measuredKeyboard, appKeyboard])

  const canUseCardPayment = observation?.kind === 'card_payment' && matchedCard !== undefined
  const canUseCardPurchase =
    observation?.kind !== 'card_payment' &&
    observation?.paymentMethod === 'Tarjeta crédito' &&
    matchedCard !== undefined &&
    kind === 'expense'

  // Active pockets stay selectable; editing a draft whose pocket was archived
  // keeps that pocket in the list so the choice is never lost silently.
  const pocketOptions = useMemo(() => {
    const active = activePockets(state)
    const current = state.pockets.find((pocket) => pocket.id === pocketId)
    if (current?.archived === true && !active.some((pocket) => pocket.id === current.id)) {
      return [...active, current]
    }
    return active
  }, [pocketId, state])
  const effectivePocketId = pocketOptions.some((pocket) => pocket.id === pocketId)
    ? pocketId
    : OPERATING_POCKET_ID
  const isCardFlow = (canUseCardPayment || canUseCardPurchase) && useMatchedCard
  const nextDraft = confirmedDraft({ ...values, pocketId: effectivePocketId }, edits)
  const safety =
    item?.status === 'review'
      ? reviewReceipt(
          item,
          withConfirmedDraft(analysis, nextDraft, todayISO),
          items,
          inboxItems,
          getLedger(state),
          isCardFlow ? undefined : effectivePocketId,
        )
      : undefined

  const keyboardOpen = measuredKeyboard > 0 || appKeyboard > 0
  // On iOS the keyboard inset is real; on Android adjustResize reports 0.
  const reviewPanelHeight = keyboardOpen
    ? Math.max(340, Math.min(520, measuredKeyboard + 180))
    : 520
  const bottomPadding =
    measuredKeyboard > 0 ? measuredKeyboard + spacing.sm : Math.max(insets.bottom, spacing.md)

  const ocrPreview = useMemo(() => {
    const text = item?.ocrText
    if (text === undefined || text.trim() === '') return undefined
    return text
      .split('\n')
      .filter((line) => line.trim() !== '')
      .slice(0, 10)
      .join('\n')
  }, [item?.ocrText])

  const embedded = route.name === 'ComprobanteReviewSheet'
  const reviewBackground = embedded ? colors.surfaceContainerLowest : colors.background
  const panelBackground = embedded ? colors.surfaceContainerLowest : colors.surface
  const close = () => navigation.goBack()

  // A native modal focuses its first field on open. The review is a reading
  // surface first, so blur it once so the keyboard does not hide the preview.
  useEffect(() => {
    if (!embedded) return
    const timer = setTimeout(() => titleInputRef.current?.blur(), 80)
    return () => clearTimeout(timer)
  }, [embedded, titleInputRef])

  const save = (confirmedDuplicateKey?: string) => {
    if (item === undefined) return
    if (!review.validate()) {
      hapticNotification('warning')
      return
    }
    const confirmOptions =
      canUseCardPayment && useMatchedCard && matchedCard !== undefined
        ? { affectsCash, cardPayment: { debtId: matchedCard.id } }
        : canUseCardPurchase && useMatchedCard && matchedCard !== undefined
          ? {
              affectsCash: false,
              cardPurchase: { debtId: matchedCard.id, installmentsTotal: 1 },
            }
          : { affectsCash }

    const result = confirm(item.id, nextDraft, {
      ...confirmOptions,
      confirmedDuplicateKey,
      displayedAdjustmentId: safety?.adjustmentId,
    })
    if (!result.ok) {
      hapticNotification('error')
      setErrors({ confirm: result.error ?? 'No se pudo registrar el movimiento.' })
      return
    }
    hapticNotification('success')
  }

  const ignoreAndClose = () => {
    if (item === undefined) return
    hapticNotification('warning')
    ignore(item.id)
    close()
  }

  const scanAgain = () => navigation.replace('EscanearComprobante')

  const sheetHeader = embedded ? (
    <SheetHeader
      title="Comprobante"
      closeLabel="Cerrar comprobante"
      onClose={close}
      respectSafeAreaTop={layout.adaptive}
    />
  ) : null
  const standaloneClose = !embedded ? (
    <View
      layout={
        item === undefined
          ? { paddingTop: insets.top + spacing.xl, paddingHorizontal: spacing.pageMargin }
          : {
              position: 'absolute',
              top: insets.top + spacing.xl,
              left: compactPreview ? spacing.xs : spacing.lg,
            }
      }
    >
      <Button
        variant="icon"
        accessibilityLabel="Cerrar comprobante"
        leftIcon={
          <Icon
            name="close"
            resizeMode="contain"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.onSurface }}
          />
        }
        onPress={close}
      />
    </View>
  ) : null

  if (item === undefined) {
    return (
      <View layout={{ flex: 1, ...safeWidth }} style={{ background: reviewBackground }}>
        {sheetHeader ?? standaloneClose}
        <View
          layout={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: spacing.xl,
            gap: spacing.sm,
          }}
        >
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            textAlign="center"
          >
            Este comprobante ya no está disponible
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            fontWeight={typography.bodyMd.fontWeight}
            lineHeight={typography.bodyMd.lineHeight}
            textAlign="center"
          >
            Vuelve a Comprobantes para ver los pendientes.
          </Text>
        </View>
      </View>
    )
  }

  const displayAmount = observation?.amount ?? draft?.amount ?? (amount > 0 ? amount : undefined)
  const displayTitle = (draft?.title ?? observation?.merchant ?? title).trim() || 'Comprobante'
  const dateISO = observation?.occurredAtISO ?? date
  const meta = [formatSpanishDate(dateISO, 'short'), category.trim()].filter(
    (value) => value !== '',
  )
  const selectedPocket = pocketOptions.find((option) => option.id === effectivePocketId)
  const effectCopy =
    matchedCard && useMatchedCard && canUseCardPayment
      ? cardPaymentEffectCopy(matchedCard.name, affectsCash)
      : matchedCard && useMatchedCard && canUseCardPurchase
        ? cardPurchaseEffectCopy(matchedCard.name, 1)
        : cashEffectCopy(kind, affectsCash, amount, selectedPocket?.name)
  const balanceAfter =
    selectedPocket && affectsCash && !isCardFlow && Number.isFinite(amount) && amount > 0 ? (
      <AllocationTotal
        label="Saldo después"
        value={selectedPocket.balance + (kind === 'income' ? amount : -amount)}
      />
    ) : null
  const panelKey =
    item.status === 'queued' || item.status === 'processing'
      ? 'skeleton'
      : item.status === 'review'
        ? 'review-form'
        : item.status

  const panelContent = (
    <>
      <View layout={{ gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.headlineMd.fontSize}
          lineHeight={typography.headlineMd.lineHeight}
          fontWeight={typography.headlineMd.fontWeight}
          numberOfLines={2}
        >
          {statusTitle(item)}
        </Text>
        {reason && !resolved && reason !== 'date_missing' ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
            numberOfLines={3}
          >
            {receiptReasonCopy(reason)}
          </Text>
        ) : null}
      </View>

      {item.status === 'queued' || item.status === 'processing' ? (
        <View layout={{ gap: spacing.md, paddingTop: spacing.sm }}>
          <View
            layout={{ width: '46%', height: 36 }}
            style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
          />
          <View
            layout={{ width: '70%', height: 16 }}
            style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
          />
          <View
            layout={{ width: '52%', height: 12 }}
            style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
          />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            fontWeight={typography.bodyMd.fontWeight}
            lineHeight={typography.bodyMd.lineHeight}
          >
            Buscando el total, la fecha y el comercio…
          </Text>
          {/* Escape hatch: a stuck scan must never dead-end the review. */}
          <Button title="Ignorar" variant="ghost" onPress={ignoreAndClose} />
        </View>
      ) : null}

      {item.status === 'failed' ? (
        <View layout={{ gap: spacing.sm, paddingTop: spacing.sm }}>
          <InlineNotice
            message={item.error ?? 'La imagen no se pudo leer. Intenta con una foto más clara.'}
            tone="error"
          />
        </View>
      ) : null}

      {item.status === 'registered' ? (
        <View layout={{ gap: spacing.md, paddingTop: spacing.sm }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View
              layout={{
                width: 40,
                height: 40,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
            >
              <Icon
                name="check"
                resizeMode="contain"
                layout={{ width: 20, height: 20 }}
                style={{ tintColor: colors.primary }}
              />
            </View>
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                fontWeight={typography.titleLg.fontWeight}
                numberOfLines={1}
              >
                {displayTitle}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
                numberOfLines={1}
              >
                {meta.join(' · ')}
              </Text>
            </View>
          </View>

          <Text
            color={colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.displayLgMobile.fontSize}
            lineHeight={typography.displayLgMobile.lineHeight}
            numberOfLines={1}
          >
            {amountLabel(displayAmount)}
          </Text>

          {embedded ? null : (
            <Button title="Escanear otro" variant="secondary" fullWidth onPress={scanAgain} />
          )}
        </View>
      ) : null}

      {item.status === 'review' ? (
        <>
          {safety?.duplicate ? (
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
                {receiptReasonCopy('duplicate_suspected')}
              </Text>
            </View>
          ) : null}

          {safety?.adjustmentId && affectsCash ? (
            <InlineNotice
              message="Ese día ajustaste este bolsillo por el mismo monto. Si el saldo ya incluye este movimiento, guárdalo solo en el historial."
              action={{
                label: 'Elegir solo historial',
                onPress: () => edit({ affectsCash: false }),
              }}
            />
          ) : null}

          <ReviewFields
            review={review}
            ocrText={item.ocrText}
            dateHint={reason === 'date_missing' ? receiptReasonCopy(reason) : undefined}
          />

          {(canUseCardPayment || canUseCardPurchase) && matchedCard !== undefined ? (
            <View layout={{ gap: spacing.xs }}>
              <ToggleSwitch
                value={useMatchedCard}
                onValueChange={(useMatchedCard) => edit({ useMatchedCard })}
                label={
                  canUseCardPayment
                    ? `Aplicar pago a ${matchedCard.name}`
                    : `Cargar a ${matchedCard.name}`
                }
              />
            </View>
          ) : null}

          <ReviewCashImpactBlock
            pocketPicker={
              !isCardFlow
                ? {
                    pockets: pocketOptions,
                    value: effectivePocketId,
                    onChange: (pocketId) => edit({ pocketId }),
                  }
                : undefined
            }
            toggle={
              !(canUseCardPurchase && useMatchedCard)
                ? {
                    value: affectsCash,
                    onChange: (next) => edit({ affectsCash: next }),
                  }
                : undefined
            }
            effectCopy={effectCopy}
            balanceAfter={balanceAfter}
            duplicate={
              safety?.duplicate
                ? {
                    resetKey: JSON.stringify([
                      safety.duplicateKey,
                      safety.adjustmentId,
                      affectsCash,
                      useMatchedCard,
                      matchedCard?.id,
                      effectCopy,
                    ]),
                    amount,
                    effect: effectCopy,
                    onConfirm: () => save(safety.duplicateKey),
                    fallback:
                      Number.isFinite(amount) && amount > 0 ? undefined : (
                        <Button
                          title="Revisar monto"
                          variant="ghost"
                          fullWidth
                          onPress={() => save()}
                        />
                      ),
                  }
                : undefined
            }
          />

          {ocrPreview !== undefined ? (
            <AdvancedOptions title="Texto del comprobante">
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {ocrPreview}
              </Text>
            </AdvancedOptions>
          ) : null}

          {errors.confirm !== undefined ? (
            <InlineNotice message={errors.confirm} tone="error" />
          ) : null}
        </>
      ) : null}
    </>
  )

  const panes = (
    <>
      <View
        layout={split ? { width: previewWidth, maxWidth: '50%' } : { flex: 1, minHeight: 120 }}
        style={{ background: colors.surfaceContainerLow }}
      >
        {preview !== undefined ? (
          <Image image={preview} resizeMode="contain" layout={{ width: '100%', height: '100%' }} />
        ) : (
          <View
            layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}
          >
            <Icon
              name="receipt"
              resizeMode="contain"
              layout={{ width: 30, height: 30 }}
              style={{ tintColor: colors.onSurfaceVariant }}
            />
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
              layout={{ width: '100%' }}
              textAlign="center"
            >
              Vista previa no disponible
            </Text>
          </View>
        )}

        {standaloneClose}

        {pageCount > 1 ? (
          <View
            layout={{
              position: 'absolute',
              top: embedded
                ? spacing.md
                : insets.top + spacing.xl + (compactPreview ? spacing.xl * 2 : 0),
              right: spacing.lg,
              paddingHorizontal: spacing.sm,
              paddingVertical: 4,
            }}
            style={{ background: colors.surface, cornerRadius: radii.full }}
          >
            <Text
              color={colors.onSurface}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
            >
              {`${pageCount} páginas`}
            </Text>
          </View>
        ) : null}
      </View>

      <View
        layout={{
          ...(split
            ? { flex: 1, paddingTop: embedded ? 0 : insets.top }
            : item.status === 'review'
              ? { height: reviewPanelHeight }
              : {}),
          ...(!split && (embedded || layout.adaptive) && item.status === 'review'
            ? { flexShrink: 1 }
            : {}),
          marginTop: split ? 0 : -radii['2xl'],
          overflow: 'hidden',
        }}
        style={{
          background: panelBackground,
          cornerRadius: split ? 0 : radii['2xl'],
          maskedCorners: ['topLeft', 'topRight'],
        }}
      >
        {split ? null : (
          <View
            layout={{ alignItems: 'center', paddingTop: spacing.sm, paddingBottom: spacing.xs }}
          >
            <View
              layout={{ width: 36, height: 4 }}
              style={{ background: colors.outlineVariant, cornerRadius: radii.full }}
            />
          </View>
        )}

        {item.status === 'review' || split ? (
          <ScrollView
            layout={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent
              layout={{
                paddingHorizontal: spacing.pageMargin,
                paddingBottom: spacing.lg,
                gap: spacing.md,
              }}
            >
              {item.status === 'review' && showCalendar ? (
                <EnteringView key="calendar" layout={{ gap: spacing.md }}>
                  <ReviewCalendar review={review} today={todayISO} />
                </EnteringView>
              ) : (
                <EnteringView key={panelKey} layout={{ gap: spacing.md }}>
                  {panelContent}
                </EnteringView>
              )}
            </ScrollViewContent>
          </ScrollView>
        ) : (
          <View
            layout={{
              paddingHorizontal: spacing.pageMargin,
              paddingBottom: spacing.lg,
              gap: spacing.md,
            }}
          >
            <EnteringView key={panelKey} layout={{ gap: spacing.md }}>
              {panelContent}
            </EnteringView>
          </View>
        )}

        {item.status === 'review' && !showCalendar ? (
          <View style={{ background: panelBackground }}>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <View
              layout={{
                flexDirection: 'row',
                gap: spacing.sm,
                paddingHorizontal: spacing.pageMargin,
                paddingTop: spacing.sm,
                paddingBottom: bottomPadding,
              }}
            >
              <Button
                title="Ignorar"
                variant={safety?.duplicate ? 'tonal' : 'secondary'}
                layout={{ flex: 1 }}
                onPress={ignoreAndClose}
              />
              {!safety?.duplicate ? (
                <Button
                  title={
                    canUseCardPayment && useMatchedCard
                      ? 'Registrar pago'
                      : canUseCardPurchase && useMatchedCard
                        ? 'Cargar a tarjeta'
                        : safety?.adjustmentId
                          ? affectsCash
                            ? kind === 'income'
                              ? 'Sumar al saldo'
                              : 'Descontar del saldo'
                            : 'Guardar en historial'
                          : 'Registrar'
                  }
                  variant="primary"
                  layout={{ flex: 2 }}
                  onPress={() => save()}
                />
              ) : null}
            </View>
          </View>
        ) : null}

        {item.status === 'registered' ? (
          <View style={{ background: panelBackground }}>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <View
              layout={{
                flexDirection: 'row',
                gap: spacing.sm,
                paddingHorizontal: spacing.pageMargin,
                paddingTop: spacing.sm,
                paddingBottom: bottomPadding,
              }}
            >
              <Button
                title="Deshacer"
                variant="secondary"
                layout={{ flex: 1 }}
                onPress={() => {
                  hapticSelection()
                  undo(item.id)
                }}
              />
              <Button title="Listo" variant="primary" layout={{ flex: 1 }} onPress={close} />
            </View>
          </View>
        ) : null}

        {item.status === 'failed' ? (
          <View style={{ background: panelBackground }}>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <View
              layout={{
                flexDirection: 'row',
                gap: spacing.sm,
                paddingHorizontal: spacing.pageMargin,
                paddingTop: spacing.sm,
                paddingBottom: bottomPadding,
              }}
            >
              <Button
                title="Reintentar"
                variant="primary"
                layout={{ flex: 2 }}
                onPress={() => {
                  hapticSelection()
                  retry(item.id)
                }}
              />
              <Button
                title="Ignorar"
                variant="secondary"
                layout={{ flex: 1 }}
                onPress={ignoreAndClose}
              />
            </View>
          </View>
        ) : null}
      </View>
    </>
  )
  return (
    <View layout={{ flex: 1, ...safeWidth }} style={{ background: reviewBackground }}>
      {sheetHeader}
      {layout.adaptive ? (
        <View
          layout={{
            flex: 1,
            flexDirection: split ? 'row' : 'column',
            width: '100%',
            maxWidth: 880,
            alignSelf: 'center',
          }}
        >
          {panes}
        </View>
      ) : (
        panes
      )}
    </View>
  )
}
