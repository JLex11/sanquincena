import { Text, View } from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Card,
  FormChapter,
  SheetFormLayout,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { AllocationTotal } from '../../components/ui/AllocationRow'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { movementIcon } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { matchCreditCardForObservation } from '../../domain/inbox/cardMatch'
import { isOpenInboxItem } from '../../domain/inbox/inboxItem'
import { analyzeMessage, bankAmountOptions, reviewedBankResult } from '../../domain/inbox/pipeline'
import { matchPocketForObservation } from '../../domain/inbox/pocketMatch'
import { bestReceivableMatch } from '../../domain/inbox/receivableMatch'
import type { EngineResult } from '../../domain/inbox/types'
import { getPocket, OPERATING_POCKET_ID, pocketDisplayLabel } from '../../domain/pockets'
import { receivableRemainingAmount } from '../../domain/receivable'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { type InboxReceipt, useInboxActions } from '../../state/inboxActions'
import {
  findRegisteredDuplicate,
  type MovementRecord,
  movementPartyKey,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from '../../state/movementRegistry'
import { useTheme } from '../../theme/tokens'
import { ReviewCalendar, ReviewFields, useReview } from '../receipts/ReviewFields'
import { confirmedDraft, reviewErrors } from '../receipts/reviewValues'
import {
  accountLabel,
  bankReviewState,
  cardPaymentEffectCopy,
  cardPurchaseEffectCopy,
  cashEffectCopy,
  duplicateCopy,
  installmentsLabel,
  issuerLabel,
  receivableCollectionEffectCopy,
  registerLabel,
  rejectCopy,
  reviewCopy,
  typeLabel,
  unmatchedCardPaymentCopy,
} from './bankCopy'
import { DuplicateConfirmation } from './DuplicateConfirmation'
import { matchesReviewedDuplicate } from './duplicateReview'
import { ReceivableLinkPicker } from './ReceivableLinkPicker'

export function AnalizarMensajeSheet({
  navigation,
  route,
}: {
  navigation: StackNavigationProp<RootStackParamList, 'AnalizarMensajeSheet'>
  route: ScreenRouteProp<RootStackParamList, 'AnalizarMensajeSheet'>
}) {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { confirm, confirmCardPurchase, confirmCardPayment, confirmReceivableCollection, undo } =
    useInboxActions()
  const { colors, spacing, typography } = useTheme()

  const inbox = useInbox()
  const itemId = route.params?.inboxItemId
  const item = itemId ? inbox.items.find((row) => row.id === itemId) : undefined
  const [text, setText] = useState(item?.rawBody ?? item?.rawPreview ?? route.params?.prefill ?? '')
  const [editing, setEditing] = useState(false)
  const [pasted, setResult] = useState<EngineResult | null>(null)
  const result = itemId ? item?.result : pasted
  const [receipt, setReceipt] = useState<InboxReceipt | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [envelopeId, setEnvelopeId] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<MovementRecord | null>(null)
  const [linkedReceivableId, setLinkedReceivableId] = useState<string | undefined>(undefined)
  const recordedSourceIdRef = useRef<string | null>(null)

  const observation =
    result?.status === 'accepted' || result?.status === 'review' ? result.observation : undefined
  const detected =
    result?.status === 'accepted' || result?.status === 'review' ? result.draft : undefined
  const matchedCard = matchCreditCardForObservation(state.debts, observation)
  const isCardPayment = observation?.type === 'card_payment'
  const review = useReview(
    {
      kind: detected?.kind ?? observation?.direction ?? 'expense',
      title: detected?.title ?? (isCardPayment ? 'Pago de tarjeta' : ''),
      amount: detected?.amount ?? observation?.amount ?? 0,
      date: detected?.startDateISO ?? observation?.occurredAtISO ?? todayISO,
      category: detected?.category ?? '',
      pocketId: detected?.pocketId ?? OPERATING_POCKET_ID,
    },
    state.anchorDateISO,
    () => {
      setDuplicate(null)
      setMessage('')
    },
  )
  const { values, edits, edit, showCalendar, setShowCalendar } = review
  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: showCalendar ? () => setShowCalendar(false) : undefined,
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [navigation, showCalendar, setShowCalendar])
  const { affectsCash } = values
  const isCardPurchase =
    values.kind === 'expense' &&
    observation?.type === 'purchase' &&
    observation.cardKind === 'credit' &&
    matchedCard !== undefined &&
    detected !== undefined
  const matchedPocket =
    !isCardPurchase && !isCardPayment
      ? matchPocketForObservation(state.pockets, observation)
      : undefined
  const installmentsTotal = observation?.installmentsCount ?? 1
  const reviewState = bankReviewState(result, matchedCard !== undefined)
  const canConfirm =
    (!itemId || (item && isOpenInboxItem(item))) && receipt === null && reviewState !== 'blocked'
  const ambiguous = reviewState === 'chooseAmount'
  const options = useMemo(
    () => (ambiguous ? bankAmountOptions(text, todayISO) : undefined),
    [ambiguous, text, todayISO],
  )

  const pocket = matchedPocket ?? getPocket(state, values.pocketId)
  const pendingReceivables = useMemo(
    () =>
      state.receivables.filter((entry) => !entry.collected && receivableRemainingAmount(entry) > 0),
    [state.receivables],
  )
  const canLinkReceivable =
    values.kind === 'income' &&
    !isCardPurchase &&
    !isCardPayment &&
    observation?.currency === 'COP' &&
    pendingReceivables.length > 0
  const suggestedReceivable = useMemo(
    () => (canLinkReceivable ? bestReceivableMatch(pendingReceivables, observation) : undefined),
    [canLinkReceivable, observation, pendingReceivables],
  )
  const linkedReceivable = canLinkReceivable
    ? pendingReceivables.find((entry) => entry.id === linkedReceivableId)
    : undefined
  const linkedRemaining = linkedReceivable ? receivableRemainingAmount(linkedReceivable) : 0
  const linkedApplied = linkedReceivable ? Math.min(Math.round(values.amount), linkedRemaining) : 0
  const linkedRemainingAfter = Math.max(0, linkedRemaining - linkedApplied)
  const effect =
    isCardPurchase && matchedCard
      ? cardPurchaseEffectCopy(matchedCard.name, installmentsTotal)
      : isCardPayment && matchedCard
        ? cardPaymentEffectCopy(matchedCard.name, affectsCash)
        : linkedReceivable !== undefined
          ? receivableCollectionEffectCopy(
              linkedReceivable.debtor,
              linkedApplied,
              linkedRemainingAfter,
              affectsCash,
              pocket?.name,
            )
          : cashEffectCopy(values.kind, affectsCash, values.amount, pocket?.name)
  const invalid = reviewErrors(values)
  const expanded =
    editing ||
    ambiguous ||
    Boolean(invalid.amount || (!isCardPayment && (invalid.title || invalid.date))) ||
    result?.status === 'review' ||
    Object.keys(review.errors).length > 0
  const income = values.kind === 'income'
  const bankText = (
    <View layout={{ gap: spacing.sm }}>
      <Text {...typography.titleLg} color={colors.onSurface}>
        Mensaje del banco
      </Text>
      <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
        {item && isOpenInboxItem(item) ? text : 'Este mensaje ya no está pendiente.'}
      </Text>
    </View>
  )
  const analyze = () => {
    const body = text.trim()
    if (body === '') {
      setError(true)
      setMessage('Pega el mensaje del banco antes de analizarlo.')
      return
    }

    const id = `paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const next = analyzeMessage(
      {
        id,
        source: 'paste',
        body,
        receivedAtISO: `${todayISO}T12:00:00`,
      },
      { todayISO },
    )
    setEnvelopeId(id)
    recordedSourceIdRef.current = null
    setResult(next)
    setReceipt(null)
    setDuplicate(null)
    setError(false)
    setMessage('')

    review.setErrors({})
  }

  const register = (allowDuplicate = false) => {
    if (!canConfirm || !observation || recordedSourceIdRef.current !== null) return
    if (!isCardPayment && !review.validate()) return
    if (
      !Number.isFinite(values.amount) ||
      values.amount <= 0 ||
      (ambiguous && edits.amount === undefined)
    ) {
      review.setErrors({
        amount:
          values.amount > 0
            ? 'Elige o escribe el monto correcto.'
            : 'El monto debe ser mayor a $0.',
      })
      return
    }
    const draft = confirmedDraft(
      { ...values, pocketId: matchedPocket?.id ?? values.pocketId },
      edits,
    )
    if (item) {
      recordedSourceIdRef.current = item.id
      const outcome = inbox.confirm(item.id, {
        displayedResult: item.result,
        reviewedDraft: draft,
        allowDuplicate,
        affectsCash: isCardPurchase ? false : affectsCash,
        pocketId: draft.pocketId,
        ...(isCardPurchase && matchedCard
          ? { cardPurchase: { debtId: matchedCard.id, installmentsTotal } }
          : {}),
        ...(isCardPayment && matchedCard ? { cardPayment: { debtId: matchedCard.id } } : {}),
        ...(linkedReceivable !== undefined
          ? { receivableCollection: { receivableId: linkedReceivable.id } }
          : {}),
      })
      if (!outcome.ok) recordedSourceIdRef.current = null
      setError(!outcome.ok)
      setMessage(
        outcome.ok
          ? (outcome.receipt?.summary ?? 'Movimiento registrado.')
          : (outcome.error ?? 'No se pudo registrar el movimiento.'),
      )
      if (outcome.ok) setReceipt(outcome.receipt ?? null)
      return
    }
    const reviewed = result && reviewedBankResult(result, draft)
    if (!reviewed || reviewed.status === 'rejected' || !reviewed.observation) {
      setError(true)
      setMessage('Revisa los datos antes de registrar el movimiento.')
      return
    }
    const { direction, occurredAtISO } = reviewed.observation
    const party = isCardPayment
      ? matchedCard?.name
      : (edits.title?.trim() ??
        observation.merchant ??
        observation.payer ??
        observation.location ??
        draft.title)
    const details = {
      ...reviewed.identity,
      amount: direction === 'income' ? values.amount : -values.amount,
      occurredAtISO,
      partyKey: movementPartyKey(party),
    }
    const sourceId =
      envelopeId ??
      recordedSourceIdRef.current ??
      `analizar-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const duplicateRecord = findRegisteredDuplicate({
      ...details,
      excludeSource: { kind: 'inbox', id: sourceId },
    })
    if (
      duplicateRecord !== undefined &&
      (!allowDuplicate || !matchesReviewedDuplicate(duplicateRecord, duplicate))
    ) {
      setDuplicate(duplicateRecord)
      setMessage('')
      return
    }

    recordedSourceIdRef.current = sourceId
    const outcome =
      isCardPurchase && matchedCard !== undefined
        ? confirmCardPurchase(matchedCard.id, draft, installmentsTotal)
        : isCardPayment && matchedCard !== undefined
          ? confirmCardPayment(matchedCard.id, values.amount, affectsCash)
          : linkedReceivable !== undefined
            ? confirmReceivableCollection({
                receivableId: linkedReceivable.id,
                amount: values.amount,
                pocketId: draft.pocketId,
                dateISO: values.date,
                affectsCash,
              })
            : confirm(draft, { affectsCash })
    if (!outcome.ok) {
      recordedSourceIdRef.current = null
      setError(true)
      setMessage(outcome.error ?? 'No se pudo registrar el movimiento.')
      return
    }
    recordRegisteredMovement({ ...details, sourceKind: 'inbox', sourceId })
    setDuplicate(null)
    setReceipt(outcome.receipt ?? null)
    setError(false)
    setMessage(outcome.receipt?.summary ?? 'Movimiento registrado.')
  }

  const handleUndo = () => {
    if (receipt === null) return
    if (item) inbox.undo(item.id)
    else undo(receipt)
    if (!item && recordedSourceIdRef.current !== null) {
      removeRegisteredMovement('inbox', recordedSourceIdRef.current)
    }
    recordedSourceIdRef.current = null
    setReceipt(null)
    setDuplicate(null)
    setError(false)
    setMessage('Movimiento deshecho.')
  }

  return (
    <SheetFormLayout
      title={itemId ? 'Revisar mensaje' : 'Analizar mensaje'}
      onClose={() => (showCalendar ? setShowCalendar(false) : navigation.goBack())}
    >
      {showCalendar ? (
        <ReviewCalendar review={review} today={todayISO} />
      ) : (
        <>
          {itemId ? (
            !receipt && (!observation || !canConfirm) ? (
              bankText
            ) : null
          ) : receipt === null ? (
            <View layout={{ gap: spacing.sm }}>
              <FormChapter title={text ? 'Mensaje del banco' : 'Pega el mensaje de tu banco'} />
              <TextField
                accessibilityLabel="Mensaje del banco"
                value={text}
                onChangeText={(value) => {
                  // Re-reading the same message preserves corrections. A replacement
                  // must never inherit a previous transaction's amount or account.
                  if (value.trim() !== text.trim() && Object.keys(edits).length) review.reset()
                  setText(value)
                  setResult(null)
                  setError(false)
                  setMessage('')
                  setDuplicate(null)
                }}
                error={error && !text.trim() ? message : undefined}
                multiline
                minHeight={160}
                placeholder="Bancolombia: Compraste COP45.000 en EXITO..."
              />
              <Button
                title={result ? 'Reanalizar' : 'Analizar mensaje'}
                accessibilityIdentifier="analyze-submit"
                variant={result ? 'secondary' : 'primary'}
                fullWidth
                onPress={analyze}
              />
              {Object.keys(edits).length > 0 ? (
                <Button variant="ghost" title="Quitar mis correcciones" onPress={review.reset} />
              ) : null}
            </View>
          ) : null}

          {message !== '' && (itemId || text.trim() !== '') && !canConfirm ? (
            <Card variant={error ? 'warning' : 'low'} padding={spacing.md}>
              <Text
                color={error ? colors.error : colors.onSurface}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {message}
              </Text>
            </Card>
          ) : null}

          {receipt ? (
            <Button title="Deshacer" variant="secondary" fullWidth onPress={handleUndo} />
          ) : observation ? (
            <View layout={{ gap: spacing.md }}>
              {canConfirm && !expanded && observation.currency === 'COP' ? (
                <PlanAmount
                  label={
                    isCardPayment
                      ? 'Pago de tarjeta'
                      : income
                        ? 'Ingreso detectado'
                        : 'Gasto detectado'
                  }
                  value={formatCOP(income ? values.amount : -values.amount)}
                />
              ) : null}
              {canConfirm && !expanded ? (
                <View>
                  <PlanLine
                    icon={movementIcon(values.title, values.category, income ? 'in' : 'out')}
                    title={values.title}
                    subtitle={formatSpanishDate(values.date, 'medium')}
                    onPress={() => setEditing(true)}
                  />
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  <PlanLine
                    icon="layers"
                    title="Categoría"
                    value={values.category || 'Sin categoría'}
                  />
                  {pocket && !isCardPurchase && !isCardPayment ? (
                    <PlanLine icon="wallet" title="Bolsillo" value={pocketDisplayLabel(pocket)} />
                  ) : null}
                </View>
              ) : null}
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {[
                  issuerLabel(observation.issuerId),
                  edits.kind === undefined ? typeLabel(observation.type) : undefined,
                  matchedCard?.name ??
                    (matchedPocket ? pocketDisplayLabel(matchedPocket) : accountLabel(observation)),
                  isCardPurchase ? installmentsLabel(installmentsTotal) : undefined,
                  observation.counterpartyAccount
                    ? `a cuenta *${observation.counterpartyAccount}`
                    : undefined,
                  isCardPayment
                    ? formatSpanishDate(observation.occurredAtISO, 'medium')
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {result?.status === 'review' &&
              !(result.reason === 'card_payment' && matchedCard && canConfirm) &&
              !(canConfirm && result.reason === 'ambiguous_amount') &&
              !(canConfirm && result.reason === 'future_date') ? (
                <Text {...typography.bodySm} color={colors.error}>
                  {observation.currency !== 'COP'
                    ? reviewCopy('foreign_currency')
                    : result.reason === 'card_payment'
                      ? unmatchedCardPaymentCopy()
                      : reviewCopy(result.reason)}
                </Text>
              ) : null}
              {canConfirm ? (
                <>
                  {itemId ? bankText : null}
                  {!expanded ? (
                    <PlanLine icon="edit" title="Corregir datos" onPress={() => setEditing(true)} />
                  ) : (
                    <ReviewFields
                      review={review}
                      payment={isCardPayment}
                      amountOptions={options}
                      amountHint={ambiguous ? reviewCopy('ambiguous_amount') : undefined}
                      dateHint={
                        result?.status === 'review' && result.reason === 'future_date'
                          ? reviewCopy('future_date')
                          : observation.warnings?.includes('date_from_received')
                            ? 'Usamos la fecha en que llegó el mensaje.'
                            : undefined
                      }
                    />
                  )}
                  {canLinkReceivable ? (
                    <ReceivableLinkPicker
                      pendingReceivables={pendingReceivables}
                      suggested={suggestedReceivable}
                      selectedReceivableId={linkedReceivable?.id}
                      onSelect={setLinkedReceivableId}
                      amount={values.amount}
                    />
                  ) : null}
                  {!isCardPurchase ? (
                    <ToggleSwitch
                      value={affectsCash}
                      onValueChange={(affectsCash) => edit({ affectsCash })}
                      label="Afectar saldo"
                    />
                  ) : null}
                  <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                    {effect}
                  </Text>
                  {message && !item?.duplicateOf ? (
                    <Text {...typography.bodySm} color={error ? colors.error : colors.onSurface}>
                      {message}
                    </Text>
                  ) : null}
                  {pocket &&
                  affectsCash &&
                  !isCardPayment &&
                  !isCardPurchase &&
                  !invalid.amount &&
                  (!ambiguous || edits.amount !== undefined) ? (
                    <AllocationTotal
                      label="Saldo después"
                      value={
                        pocket.balance +
                        (linkedReceivable !== undefined
                          ? linkedApplied
                          : income
                            ? values.amount
                            : -values.amount)
                      }
                    />
                  ) : null}
                  {item?.duplicateOf || duplicate ? (
                    <>
                      <Text {...typography.bodySm} color={colors.error}>
                        {duplicate
                          ? duplicateCopy(duplicate)
                          : (item?.error ??
                            'Posible duplicado. Regístralo solo si es otro movimiento.')}
                      </Text>
                      {!invalid.amount && (!ambiguous || edits.amount !== undefined) ? (
                        <DuplicateConfirmation
                          key={JSON.stringify([
                            item?.id ?? envelopeId,
                            item?.duplicateOf ?? duplicate,
                            values,
                            matchedCard?.id,
                            pocket?.id,
                            effect,
                          ])}
                          amount={values.amount}
                          effect={effect}
                          onConfirm={() => register(true)}
                        />
                      ) : (
                        <Button
                          title="Revisar monto"
                          variant="ghost"
                          fullWidth
                          onPress={() => register(false)}
                        />
                      )}
                    </>
                  ) : (
                    <Button
                      title={registerLabel(
                        values.kind,
                        affectsCash,
                        isCardPurchase,
                        isCardPayment,
                        linkedReceivable !== undefined
                          ? { settled: linkedRemainingAfter === 0 }
                          : undefined,
                      )}
                      fullWidth
                      onPress={() => register(false)}
                    />
                  )}
                </>
              ) : null}
            </View>
          ) : null}

          {result?.status === 'rejected' ? (
            <Card variant="warning" padding={spacing.md}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {rejectCopy(result.reason)}
              </Text>
            </Card>
          ) : null}

          {result?.status === 'review' && observation === undefined ? (
            <Card variant="warning" padding={spacing.md}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {reviewCopy(result.reason)}
              </Text>
            </Card>
          ) : null}
        </>
      )}
    </SheetFormLayout>
  )
}
