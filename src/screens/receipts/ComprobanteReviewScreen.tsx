import {
  Image,
  ScrollView,
  ScrollViewContent,
  Text,
  type TextInputRef,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  isValidISODateInput,
  SegmentedControl,
  TextField,
  ToggleSwitch,
  useAppKeyboardInset,
} from '../../components/ui'
import type { MovementDraft } from '../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { matchCreditCardForObservation } from '../../domain/inbox/cardMatch'
import { isValidISODate } from '../../domain/inbox/dates'
import { matchPocketForObservation } from '../../domain/inbox/pocketMatch'
import { activePockets, maskedPocketAccountRef, OPERATING_POCKET_ID } from '../../domain/pockets'
import type { MovementKind, PocketId } from '../../domain/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useReceipts } from '../../state/ReceiptStore'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { useTheme } from '../../theme/tokens'
import { cardPaymentEffectCopy, cardPurchaseEffectCopy } from '../inbox/bankCopy'
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { DetectedAmounts } from './DetectedAmounts'
import { receiptReasonCopy } from './receiptCopy'
import { useReceiptImage } from './useReceiptImage'

export interface ComprobanteReviewScreenProps {
  navigation: StackNavigationProp<RootStackParamList>
  route: ScreenRouteProp<RootStackParamList, 'ComprobanteReview' | 'ComprobanteReviewSheet'>
}

interface FormErrors {
  title?: string
  amount?: string
  date?: string
  confirm?: string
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
  const { items, confirm, ignore, undo, retry } = useReceipts()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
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

  const [kind, setKind] = useState<MovementKind>(
    () => draft?.kind ?? (observation?.direction === 'income' ? 'income' : 'expense'),
  )
  const [title, setTitle] = useState(() => draft?.title ?? observation?.merchant ?? '')
  const [amount, setAmount] = useState(() => draft?.amount ?? observation?.amount ?? 0)
  const [date, setDate] = useState(
    () => draft?.startDateISO ?? observation?.occurredAtISO ?? todayISO,
  )
  const [category, setCategory] = useState(() => draft?.category ?? observation?.category ?? '')
  const [pocketId, setPocketId] = useState<PocketId>(
    () => matchedPocket?.id ?? draft?.pocketId ?? OPERATING_POCKET_ID,
  )
  const [affectsCash, setAffectsCash] = useState(() =>
    observation !== undefined ? observation.occurredAtISO >= state.anchorDateISO : true,
  )
  const [affectsCashTouched, setAffectsCashTouched] = useState(false)
  const [useMatchedCard, setUseMatchedCard] = useState(true)
  const [errors, setErrors] = useState<FormErrors>({})
  const [showCalendar, setShowCalendar] = useState(false)

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: showCalendar ? () => setShowCalendar(false) : undefined,
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [navigation, showCalendar])
  const syncedAnalysisRef = useRef<unknown>(undefined)
  const titleInputRef = useRef<TextInputRef | null>(null)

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

  useEffect(() => {
    if (item === undefined || analysis === undefined || analysis.status === 'rejected') return
    if (syncedAnalysisRef.current === analysis) return
    syncedAnalysisRef.current = analysis
    const nextObservation =
      analysis.status === 'accepted' || analysis.status === 'review'
        ? analysis.observation
        : undefined
    const nextDraft =
      analysis.status === 'accepted' || analysis.status === 'review' ? analysis.draft : undefined
    setKind(nextDraft?.kind ?? (nextObservation?.direction === 'income' ? 'income' : 'expense'))
    setTitle(nextDraft?.title ?? nextObservation?.merchant ?? '')
    setAmount(nextDraft?.amount ?? nextObservation?.amount ?? 0)
    setDate(nextDraft?.startDateISO ?? nextObservation?.occurredAtISO ?? todayISO)
    setCategory(nextDraft?.category ?? nextObservation?.category ?? '')
    setPocketId(matchedPocket?.id ?? nextDraft?.pocketId ?? OPERATING_POCKET_ID)
    setAffectsCash(
      nextObservation !== undefined ? nextObservation.occurredAtISO >= state.anchorDateISO : true,
    )
    setAffectsCashTouched(false)
    setUseMatchedCard(true)
    setErrors({})
    setShowCalendar(false)
    // The analysis is the source of truth; rehydrate only when it changes for
    // this item. matchedPocket is derived from that analysis observation, and
    // the ref guard above keeps pocket-only changes from rehydrating again.
  }, [analysis, item, matchedPocket, state.anchorDateISO, todayISO])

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
  const close = () => navigation.goBack()

  // A native modal focuses its first field on open. The review is a reading
  // surface first, so blur it once so the keyboard does not hide the preview.
  useEffect(() => {
    if (!embedded) return
    const timer = setTimeout(() => titleInputRef.current?.blur(), 80)
    return () => clearTimeout(timer)
  }, [embedded])

  const save = () => {
    if (item === undefined) return
    const nextErrors: FormErrors = {}
    if (title.trim() === '') nextErrors.title = 'Escribe un nombre para el movimiento.'
    if (!Number.isFinite(amount) || amount <= 0) nextErrors.amount = 'El monto debe ser mayor a $0.'
    if (!isValidISODateInput(date) || !isValidISODate(date)) {
      nextErrors.date = 'Usa una fecha válida en formato AAAA-MM-DD.'
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    const nextDraft: MovementDraft = {
      kind,
      title: title.trim(),
      amount,
      frequency: 'once',
      startDateISO: date,
      category: category.trim(),
      pocketId: effectivePocketId,
      provenance: {
        kind: 'explicit',
        title: 'explicit',
        amount: 'explicit',
        frequency: 'default',
        startDate: 'explicit',
        category: category.trim() !== '' ? 'explicit' : 'default',
        pocket: 'explicit',
      },
      ambiguousAmount: false,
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

    const result = confirm(item.id, nextDraft, confirmOptions)
    if (!result.ok) {
      setErrors({ confirm: result.error ?? 'No se pudo registrar el movimiento.' })
    }
  }

  const ignoreAndClose = () => {
    if (item === undefined) return
    ignore(item.id)
    close()
  }

  const scanAgain = () => navigation.replace('EscanearComprobante')

  if (item === undefined) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
        <View
          layout={{
            paddingTop: insets.top + spacing.xl,
            paddingHorizontal: spacing.pageMargin,
          }}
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
            Vuelve a la bandeja para ver los comprobantes pendientes.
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

  const panelContent = (
    <>
      <View layout={{ gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.headlineMd.fontSize}
          lineHeight={typography.headlineMd.lineHeight}
          fontWeight={typography.headlineMd.fontWeight}
          numberOfLines={1}
        >
          {statusTitle(item)}
        </Text>
        {reason !== undefined ? (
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
            Estamos detectando el total, la fecha y el comercio. Esto toma unos segundos.
          </Text>
        </View>
      ) : null}

      {item.status === 'failed' ? (
        <View layout={{ gap: spacing.sm, paddingTop: spacing.sm }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            fontWeight={typography.bodyMd.fontWeight}
            lineHeight={typography.bodyMd.lineHeight}
          >
            {item.error ?? 'La imagen no se pudo leer. Intenta con una foto más clara.'}
          </Text>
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
          <Text
            color={colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.displayLgMobile.fontSize}
            lineHeight={typography.displayLgMobile.lineHeight}
            numberOfLines={1}
          >
            {amountLabel(amount)}
          </Text>

          {item.duplicateOf !== undefined ? (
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

          <SegmentedControl<MovementKind>
            options={[
              { value: 'expense', label: 'Gasto' },
              { value: 'income', label: 'Ingreso' },
            ]}
            value={kind}
            onChange={setKind}
            fullWidth
          />

          <TextField
            inputRef={titleInputRef}
            label="Nombre"
            value={title}
            placeholder="Ej. Éxito, Uber, transferencia"
            onChangeText={(nextText) => {
              setTitle(nextText)
              if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
            }}
            error={errors.title}
          />

          <MoneyInput
            label="Monto"
            value={amount}
            onChangeValue={(nextAmount) => {
              setAmount(nextAmount)
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
            }}
            error={errors.amount}
          />

          <DetectedAmounts
            text={item.ocrText}
            current={amount}
            onSelect={(nextAmount) => {
              setAmount(nextAmount)
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
            }}
          />

          <MovementDateField
            label="Fecha"
            value={date}
            error={errors.date}
            actions={[]}
            open={false}
            onToggle={() => {}}
            onCalendar={() => {
              titleInputRef.current?.blur()
              setShowCalendar(true)
            }}
          />

          <TextField
            label="Categoría"
            value={category}
            placeholder="Ej. Comida, Transporte"
            onChangeText={setCategory}
          />

          {(canUseCardPayment || canUseCardPurchase) && matchedCard !== undefined ? (
            <View layout={{ gap: spacing.xs }}>
              <ToggleSwitch
                value={useMatchedCard}
                onValueChange={setUseMatchedCard}
                label={
                  canUseCardPayment
                    ? `Aplicar pago a ${matchedCard.name}`
                    : `Cargar a ${matchedCard.name}`
                }
              />
              {useMatchedCard ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {canUseCardPayment
                    ? cardPaymentEffectCopy(matchedCard.name, affectsCash)
                    : cardPurchaseEffectCopy(matchedCard.name, 1)}
                </Text>
              ) : null}
            </View>
          ) : null}

          {!((canUseCardPayment || canUseCardPurchase) && useMatchedCard) ? (
            <View layout={{ gap: spacing.xs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Bolsillo
              </Text>
              <SegmentedControl<PocketId>
                options={pocketOptions.map((pocket) => {
                  const masked = maskedPocketAccountRef(pocket)
                  return {
                    value: pocket.id,
                    label: masked !== undefined ? `${pocket.name} ${masked}` : pocket.name,
                  }
                })}
                value={effectivePocketId}
                onChange={setPocketId}
                fullWidth
              />
            </View>
          ) : null}

          {!(canUseCardPurchase && useMatchedCard) ? (
            <ToggleSwitch
              value={affectsCash}
              onValueChange={(next) => {
                setAffectsCashTouched(true)
                setAffectsCash(next)
              }}
              label="Afectar saldo"
              accessibilityLabel={`Afectar saldo al registrar ${title}`}
            />
          ) : null}

          {ocrPreview !== undefined ? (
            <AdvancedOptions title="Texto detectado" summary="OCR">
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
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {errors.confirm}
            </Text>
          ) : null}
        </>
      ) : null}
    </>
  )

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <View layout={{ flex: 1, minHeight: 120 }} style={{ background: colors.surfaceContainerLow }}>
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
            >
              Vista previa no disponible
            </Text>
          </View>
        )}

        <View
          layout={{
            position: 'absolute',
            top: insets.top + spacing.xl,
            left: spacing.lg,
          }}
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

        {pageCount > 1 ? (
          <View
            layout={{
              position: 'absolute',
              top: insets.top + spacing.xl,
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
          ...(item.status === 'review' ? { height: reviewPanelHeight } : {}),
          marginTop: -radii['2xl'],
          overflow: 'hidden',
        }}
        style={{
          background: colors.surface,
          cornerRadius: radii['2xl'],
          maskedCorners: ['topLeft', 'topRight'],
        }}
      >
        <View layout={{ alignItems: 'center', paddingTop: spacing.sm, paddingBottom: spacing.xs }}>
          <View
            layout={{ width: 36, height: 4 }}
            style={{ background: colors.outlineVariant, cornerRadius: radii.full }}
          />
        </View>

        {item.status === 'review' ? (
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
              {showCalendar ? (
                <View layout={{ gap: spacing.md }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                    <BackToMovement
                      label="Volver a la revisión"
                      onPress={() => setShowCalendar(false)}
                    />
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                    >
                      Elegir fecha
                    </Text>
                  </View>
                  <MovementCalendar
                    value={isValidISODateInput(date) ? date : todayISO}
                    today={todayISO}
                    onMonthChange={() => {}}
                    onSelect={(nextDate) => {
                      setDate(nextDate)
                      if (!affectsCashTouched && isValidISODateInput(nextDate)) {
                        setAffectsCash(nextDate >= state.anchorDateISO)
                      }
                      if (errors.date) setErrors((prev) => ({ ...prev, date: undefined }))
                      setShowCalendar(false)
                    }}
                  />
                </View>
              ) : (
                panelContent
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
            {panelContent}
          </View>
        )}

        {item.status === 'review' && !showCalendar ? (
          <View style={{ background: colors.surface }}>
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
                title={
                  canUseCardPayment && useMatchedCard
                    ? 'Registrar pago'
                    : canUseCardPurchase && useMatchedCard
                      ? 'Cargar a tarjeta'
                      : 'Registrar'
                }
                variant="primary"
                layout={{ flex: 2 }}
                onPress={save}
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

        {item.status === 'registered' ? (
          <View style={{ background: colors.surface }}>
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
                onPress={() => undo(item.id)}
              />
              <Button title="Listo" variant="primary" layout={{ flex: 1 }} onPress={close} />
            </View>
          </View>
        ) : null}

        {item.status === 'failed' ? (
          <View style={{ background: colors.surface }}>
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
                onPress={() => retry(item.id)}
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
    </View>
  )
}
