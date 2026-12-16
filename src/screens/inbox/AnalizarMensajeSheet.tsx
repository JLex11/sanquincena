import { Text, View } from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Card,
  EnteringView,
  FormChapter,
  InlineNotice,
  SelectField,
  SheetFormLayout,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { AllocationTotal } from '../../components/ui/AllocationRow'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { movementIcon } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { BankMatch } from '../../domain/inbox/bankResolution'
import { captureDefaults } from '../../domain/inbox/captureDefaults'
import { matchCreditCardForObservation } from '../../domain/inbox/cardMatch'
import { isOpenInboxItem } from '../../domain/inbox/inboxItem'
import { analyzeMessage, bankAmountOptions, reviewedBankResult } from '../../domain/inbox/pipeline'
import { matchPocketForObservation } from '../../domain/inbox/pocketMatch'
import type { EngineResult } from '../../domain/inbox/types'
import {
  activePockets,
  getPocket,
  OPERATING_POCKET_ID,
  pocketDisplayLabel,
} from '../../domain/pockets'
import { receivableRemainingAmount } from '../../domain/receivable'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { collectionIdsForReceipt } from '../../state/availableCollectionLinks'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import {
  type InboxConfirmResult,
  type InboxReceipt,
  useInboxActions,
} from '../../state/inboxActions'
import {
  findRegisteredDuplicate,
  type MovementRecord,
  movementPartyKey,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from '../../state/movementRegistry'
import { forTransferMatching, rememberConfirmedTransfer } from '../../state/transferAssociations'
import { forgetTransferSource } from '../../state/transferMemory'
import { useTheme } from '../../theme/tokens'
import { ReviewCalendar, ReviewFields, useReview } from '../receipts/ReviewFields'
import { confirmedDraft, reviewErrors } from '../receipts/reviewValues'
import { BankMatchChoice, useBankChoices } from './BankMatchChoice'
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
import { debtSplitReceipt } from './debtSplitReceipt'
import { matchesReviewedDuplicate } from './duplicateReview'
import { ExistingCollectionChoices, ReceivableLinkPicker } from './ReceivableLinkPicker'
import { useCollectionLink } from './useCollectionLink'
import { useTransferAssociation } from './useTransferAssociation'

export function AnalizarMensajeSheet({
  navigation,
  route,
}: {
  navigation: StackNavigationProp<RootStackParamList, 'AnalizarMensajeSheet'>
  route: ScreenRouteProp<RootStackParamList, 'AnalizarMensajeSheet'>
}) {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const {
    confirm,
    confirmCardPurchase,
    confirmCardPayment,
    confirmReceivableCollection,
    confirmBank,
    confirmCollectionLink,
    undo,
  } = useInboxActions()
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
  const recordedSourceIdRef = useRef<string | null>(null)

  const observation =
    result?.status === 'accepted' || result?.status === 'review' ? result.observation : undefined
  const detected =
    result?.status === 'accepted' || result?.status === 'review' ? result.draft : undefined
  const matchedCard = matchCreditCardForObservation(state.debts, observation)
  const isCardPayment = observation?.type === 'card_payment'
  const creditPurchase = observation?.type === 'purchase' && observation.cardKind === 'credit'
  const matchedPocket =
    !isCardPayment && !(creditPurchase && matchedCard && detected)
      ? matchPocketForObservation(state.pockets, observation)
      : undefined
  const ordinaryPurchase =
    observation?.type === 'purchase' && observation.currency === 'COP' && !creditPurchase
  const initialPocketId = matchedPocket?.id ?? detected?.pocketId ?? OPERATING_POCKET_ID
  const review = useReview(
    {
      kind: detected?.kind ?? observation?.direction ?? 'expense',
      title: detected?.title ?? (isCardPayment ? 'Pago de tarjeta' : ''),
      amount: detected?.amount ?? observation?.amount ?? 0,
      date: detected?.startDateISO ?? observation?.occurredAtISO ?? todayISO,
      category: detected?.category ?? '',
      pocketId: initialPocketId,
    },
    state.anchorDateISO,
    () => {
      setDuplicate(null)
      setMessage('')
    },
    ordinaryPurchase && detected
      ? (title) =>
          captureDefaults(
            state,
            todayISO,
            { ...detected, title, pocketId: initialPocketId },
            observation,
          )
      : undefined,
  )
  const { values, edits, edit, showCalendar, setShowCalendar } = review
  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: showCalendar ? () => setShowCalendar(false) : undefined,
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [navigation, showCalendar, setShowCalendar])
  const { affectsCash } = values
  const { association, party } = useTransferAssociation(observation)
  const isCardPurchase =
    values.kind === 'expense' &&
    creditPurchase &&
    matchedCard !== undefined &&
    detected !== undefined
  const installmentsTotal = observation?.installmentsCount ?? 1
  const reviewState = bankReviewState(result, matchedCard !== undefined)
  const canConfirm =
    (!itemId || (item && isOpenInboxItem(item))) && receipt === null && reviewState !== 'blocked'
  const ambiguous = reviewState === 'chooseAmount'
  const options = useMemo(
    () => (ambiguous ? bankAmountOptions(text, todayISO) : undefined),
    [ambiguous, text, todayISO],
  )

  const pocket = getPocket(state, values.pocketId)
  const pendingReceivables = useMemo(
    () =>
      state.receivables.filter((entry) => !entry.collected && receivableRemainingAmount(entry) > 0),
    [state.receivables],
  )
  const canLinkReceivable =
    values.kind === 'income' && !isCardPurchase && !isCardPayment && observation?.currency === 'COP'
  const {
    pickerProps,
    linkedReceivable,
    linkedApplied,
    linkedRemainingAfter,
    split,
    invalidSplit,
    links,
    dismissLinks,
  } = useCollectionLink(
    pendingReceivables,
    observation ? forTransferMatching(state, observation) : undefined,
    values.amount,
    values.date,
    canLinkReceivable,
    itemId ?? envelopeId,
    party,
  )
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
  const candidate =
    result && canConfirm && (!ambiguous || edits.amount !== undefined)
      ? reviewedBankResult(result, confirmedDraft(values, edits))
      : undefined
  const { bank, openDebt } = useBankChoices(
    candidate && candidate.status !== 'rejected' && candidate.observation && !split && !links.length
      ? forTransferMatching(state, candidate.observation)
      : undefined,
    itemId ?? envelopeId,
    affectsCash,
    Boolean(item?.duplicateOf || duplicate),
    candidate && candidate.status !== 'rejected' ? candidate.identity : undefined,
  )
  const needsChoice =
    pickerProps.needsChoice && !bank && (!links.length || !!item?.duplicateOf || !!duplicate)
  const debtReview =
    bank?.hasPaymentLink || bank?.splitOnly || bank?.matches.some((row) => row.kind === 'debt')
  const linkedBank = receipt?.kind === 'bank_match' && receipt.bank.kind === 'existing'
  const splitReceipt = debtSplitReceipt(
    state,
    receipt?.kind === 'bank_match' ? receipt.bank : undefined,
  )
  const expanded =
    editing ||
    ambiguous ||
    Boolean(invalid.amount || (!isCardPayment && (invalid.title || invalid.date))) ||
    (result?.status === 'review' && !(result.reason === 'external_transfer' && debtReview)) ||
    Object.keys(review.errors).length > 0
  const income = values.kind === 'income'
  const pocketChoices = expanded && ordinaryPurchase && !income ? activePockets(state) : []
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
      hapticNotification('warning')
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

  const register = (
    allowDuplicate = false,
    linkedCollectionIds?: string[],
    bankMatch?: BankMatch,
  ) => {
    if (
      needsChoice ||
      invalidSplit ||
      !canConfirm ||
      !observation ||
      recordedSourceIdRef.current !== null
    ) {
      hapticNotification('warning')
      return
    }
    if (!isCardPayment && !review.validate()) {
      hapticNotification('warning')
      return
    }
    if (
      !Number.isFinite(values.amount) ||
      values.amount <= 0 ||
      (ambiguous && edits.amount === undefined)
    ) {
      hapticNotification('warning')
      review.setErrors({
        amount:
          values.amount > 0
            ? 'Elige o escribe el monto correcto.'
            : 'El monto debe ser mayor a $0.',
      })
      return
    }
    const draft = confirmedDraft(values, edits)
    if (item) {
      recordedSourceIdRef.current = item.id
      let outcome: InboxConfirmResult
      try {
        outcome = inbox.confirm(item.id, {
          displayedResult: item.result,
          bankMatch,
          reviewedDraft: draft,
          allowDuplicate,
          affectsCash: isCardPurchase ? false : affectsCash,
          pocketId: draft.pocketId,
          ...(isCardPurchase && matchedCard
            ? { cardPurchase: { debtId: matchedCard.id, installmentsTotal } }
            : {}),
          ...(isCardPayment && matchedCard ? { cardPayment: { debtId: matchedCard.id } } : {}),
          ...(split ? { receivableCollection: split } : {}),
          linkedCollectionIds,
        })
      } catch {
        recordedSourceIdRef.current = null
        hapticNotification('error')
        setError(true)
        setMessage('No se pudo registrar el movimiento.')
        return
      }
      if (!outcome.ok) recordedSourceIdRef.current = null
      if (outcome.ok) {
        hapticNotification('success')
      } else if (
        item.duplicateOf !== undefined ||
        (outcome.error?.includes('Registrar de todos modos') ?? false)
      ) {
        hapticNotification('warning')
      } else {
        hapticNotification('error')
      }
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
      hapticNotification('warning')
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
      bankMatch?.kind !== 'existing' &&
      (!allowDuplicate || !matchesReviewedDuplicate(duplicateRecord, duplicate))
    ) {
      hapticNotification('warning')
      setDuplicate(duplicateRecord)
      setMessage('')
      return
    }

    recordedSourceIdRef.current = sourceId
    let outcome: InboxConfirmResult
    try {
      outcome = bankMatch
        ? confirmBank({ match: bankMatch, observation: reviewed.observation, affectsCash })
        : isCardPurchase && matchedCard !== undefined
          ? confirmCardPurchase(matchedCard.id, draft, installmentsTotal)
          : isCardPayment && matchedCard !== undefined
            ? confirmCardPayment(matchedCard.id, values.amount, affectsCash)
            : linkedCollectionIds
              ? confirmCollectionLink(linkedCollectionIds, values.amount, values.date)
              : split
                ? confirmReceivableCollection({
                    ...split,
                    amount: values.amount,
                    pocketId: draft.pocketId,
                    dateISO: values.date,
                    affectsCash,
                  })
                : confirm(draft, { affectsCash })
    } catch {
      recordedSourceIdRef.current = null
      hapticNotification('error')
      setError(true)
      setMessage('No se pudo registrar el movimiento.')
      return
    }
    if (!outcome.ok) {
      recordedSourceIdRef.current = null
      hapticNotification('error')
      setError(true)
      setMessage(outcome.error ?? 'No se pudo registrar el movimiento.')
      return
    }
    hapticNotification('success')
    rememberConfirmedTransfer(state, reviewed.observation, outcome.receipt, sourceId)
    recordRegisteredMovement({
      ...details,
      sourceKind: 'inbox',
      sourceId,
      collectionIds: collectionIdsForReceipt(outcome.receipt),
    })
    setDuplicate(null)
    setReceipt(outcome.receipt ?? null)
    setError(false)
    setMessage(outcome.receipt?.summary ?? 'Movimiento registrado.')
  }

  const handleUndo = () => {
    if (receipt === null) return
    const reversed = item ? inbox.undo(item.id) : undo(receipt)
    if ((item && reversed !== true) || (typeof reversed === 'object' && !reversed.ok)) {
      hapticNotification('error')
      setError(true)
      setMessage(
        typeof reversed === 'object' && 'error' in reversed && reversed.error
          ? reversed.error
          : 'No se pudo deshacer el movimiento.',
      )
      return
    }
    hapticSelection()
    if (!item && recordedSourceIdRef.current !== null) {
      removeRegisteredMovement('inbox', recordedSourceIdRef.current)
      forgetTransferSource(recordedSourceIdRef.current)
    }
    recordedSourceIdRef.current = null
    setReceipt(null)
    setDuplicate(null)
    setError(false)
    setMessage(linkedBank ? 'Mensaje desvinculado. El saldo no cambió.' : 'Movimiento deshecho.')
  }

  const reviewingCollection =
    linkedReceivable &&
    canConfirm &&
    !expanded &&
    !showCalendar &&
    !needsChoice &&
    !bank &&
    !links.length &&
    !item?.duplicateOf &&
    !duplicate
  const balanceAfter =
    pocket &&
    affectsCash &&
    !isCardPayment &&
    !isCardPurchase &&
    !invalid.amount &&
    (!ambiguous || edits.amount !== undefined) ? (
      <AllocationTotal
        label="Saldo después"
        value={pocket.balance + (income ? values.amount : -values.amount)}
      />
    ) : null
  const submit = (
    <Button
      title={registerLabel(
        values.kind,
        affectsCash,
        isCardPurchase,
        isCardPayment,
        linkedReceivable ? { settled: linkedRemainingAfter === 0 } : undefined,
      )}
      fullWidth
      disabled={invalidSplit}
      onPress={() => register(false)}
    />
  )
  return (
    <SheetFormLayout
      footerPlacement="fixed"
      footer={
        reviewingCollection ? (
          <View layout={{ gap: spacing.sm }}>
            {balanceAfter}
            {submit}
          </View>
        ) : undefined
      }
      title={itemId ? 'Revisar mensaje' : 'Analizar mensaje'}
      onClose={() => (showCalendar ? setShowCalendar(false) : navigation.goBack())}
    >
      {showCalendar ? (
        <EnteringView key="review-calendar">
          <ReviewCalendar review={review} today={todayISO} />
        </EnteringView>
      ) : (
        <>
          {itemId ? (
            !receipt && (!observation || !canConfirm) ? (
              bankText
            ) : null
          ) : receipt === null && !reviewingCollection ? (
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

          {splitReceipt && !error ? (
            <PlanLine
              icon="debts"
              title={splitReceipt.title}
              subtitle={linkedBank ? 'Ver reparto · Saldo sin cambios' : 'Ver reparto'}
              onPress={() => navigation.navigate('RepartoDeudaSheet', splitReceipt.params)}
            />
          ) : message !== '' && (itemId || text.trim() !== '') && !canConfirm ? (
            <InlineNotice message={message} tone={error ? 'error' : 'neutral'} />
          ) : null}

          {receipt ? association : null}
          {receipt ? (
            <EnteringView key="receipt-actions">
              <Button
                title={linkedBank ? 'Desvincular' : 'Deshacer'}
                variant="secondary"
                fullWidth
                onPress={handleUndo}
              />
            </EnteringView>
          ) : observation ? (
            <View layout={{ gap: spacing.md }}>
              {canConfirm && !expanded && observation.currency === 'COP' ? (
                <PlanAmount
                  label={
                    needsChoice
                      ? '¿Qué recibiste?'
                      : debtReview
                        ? 'Transferencia enviada'
                        : linkedReceivable
                          ? 'Cobro'
                          : isCardPayment
                            ? 'Pago de tarjeta'
                            : observation.type === 'refund'
                              ? 'Devolución'
                              : income
                                ? 'Ingreso detectado'
                                : 'Gasto detectado'
                  }
                  value={formatCOP(income ? values.amount : -values.amount)}
                />
              ) : null}
              {canConfirm && !expanded ? (
                <View>
                  {(linkedReceivable || needsChoice) && values.title === 'Ingreso' ? (
                    <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                      {formatSpanishDate(values.date, 'medium')}
                    </Text>
                  ) : (
                    <>
                      <PlanLine
                        icon={movementIcon(values.title, values.category, income ? 'in' : 'out')}
                        title={
                          association && !edits.title && observation.type === 'transfer_out'
                            ? 'Transferencia'
                            : values.title
                        }
                        subtitle={formatSpanishDate(values.date, 'medium')}
                        onPress={() => setEditing(true)}
                      />
                      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                    </>
                  )}
                  {!debtReview && !linkedReceivable && !needsChoice ? (
                    <PlanLine
                      icon="layers"
                      title="Categoría"
                      value={values.category || 'Sin categoría'}
                    />
                  ) : null}
                  {pocket && !debtReview && !isCardPurchase && !isCardPayment ? (
                    <PlanLine icon="wallet" title="Bolsillo" value={pocketDisplayLabel(pocket)} />
                  ) : null}
                </View>
              ) : null}
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {[
                  issuerLabel(observation.issuerId),
                  edits.kind === undefined ? typeLabel(observation.type) : undefined,
                  debtReview
                    ? undefined
                    : (matchedCard?.name ??
                      (matchedPocket && !ordinaryPurchase
                        ? pocketDisplayLabel(matchedPocket)
                        : accountLabel(observation))),
                  isCardPurchase ? installmentsLabel(installmentsTotal) : undefined,
                  observation.counterpartyAccount &&
                  !association &&
                  !values.title.includes(observation.counterpartyAccount)
                    ? `${income ? 'de' : 'a'} cuenta *${observation.counterpartyAccount.slice(-4)}`
                    : undefined,
                  isCardPayment
                    ? formatSpanishDate(observation.occurredAtISO, 'medium')
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {association}
              {result?.status === 'review' &&
              !(bank && result.reason === 'external_transfer') &&
              !(result.reason === 'card_payment' && matchedCard && canConfirm) &&
              !(canConfirm && result.reason === 'ambiguous_amount') &&
              !(canConfirm && result.reason === 'future_date') ? (
                <InlineNotice
                  tone="error"
                  message={
                    observation.currency !== 'COP'
                      ? reviewCopy('foreign_currency')
                      : result.reason === 'card_payment'
                        ? unmatchedCardPaymentCopy()
                        : reviewCopy(result.reason)
                  }
                />
              ) : null}
              {canConfirm ? (
                <>
                  {itemId ? bankText : null}
                  {!expanded ? (
                    <PlanLine icon="edit" title="Corregir datos" onPress={() => setEditing(true)} />
                  ) : (
                    <EnteringView key="review-fields">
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
                    </EnteringView>
                  )}
                  {pocketChoices.length > 1 ? (
                    <EnteringView key="pocket-choices">
                      <SelectField
                        label="Bolsillo"
                        value={values.pocketId}
                        options={pocketChoices.map((choice) => ({
                          value: choice.id,
                          label: pocketDisplayLabel(choice),
                        }))}
                        onChange={(pocketId) => {
                          hapticSelection()
                          edit({ pocketId })
                        }}
                      />
                    </EnteringView>
                  ) : null}
                  {bank ? (
                    <>
                      <BankMatchChoice
                        key={bank.scope}
                        {...bank}
                        onCashChange={(affectsCash) => edit({ affectsCash })}
                        onConfirm={(match) => register(false, undefined, match)}
                      />
                      {message && error ? <InlineNotice message={message} tone="error" /> : null}
                    </>
                  ) : links.length && !item?.duplicateOf && !duplicate ? (
                    <>
                      <ExistingCollectionChoices
                        links={links}
                        onLink={(ids) => register(false, ids)}
                        onOther={dismissLinks}
                      />
                      {message && error ? <InlineNotice message={message} tone="error" /> : null}
                    </>
                  ) : needsChoice ? (
                    <EnteringView key="receivable-choice">
                      <ReceivableLinkPicker {...pickerProps} />
                    </EnteringView>
                  ) : (
                    <>
                      {canLinkReceivable ? (
                        <EnteringView key="receivable-picker">
                          <ReceivableLinkPicker {...pickerProps} />
                        </EnteringView>
                      ) : null}
                      {openDebt ? (
                        <Button title="Pagar deuda" fullWidth variant="tonal" onPress={openDebt} />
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
                        <InlineNotice message={message} tone={error ? 'error' : 'success'} />
                      ) : null}
                      {reviewingCollection ? null : balanceAfter}
                      {item?.duplicateOf || duplicate ? (
                        <EnteringView
                          key={duplicate ? 'duplicate' : 'item-duplicate'}
                          layout={{ gap: spacing.sm }}
                        >
                          <InlineNotice
                            tone="error"
                            message={
                              duplicate
                                ? duplicateCopy(duplicate)
                                : (item?.error ??
                                  'Posible duplicado. Regístralo solo si es otro movimiento.')
                            }
                          />
                          {!invalidSplit &&
                          !invalid.amount &&
                          (!ambiguous || edits.amount !== undefined) ? (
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
                        </EnteringView>
                      ) : reviewingCollection ? null : (
                        submit
                      )}
                    </>
                  )}
                </>
              ) : null}
            </View>
          ) : null}

          {result?.status === 'rejected' ? (
            <EnteringView key={result.reason}>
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
            </EnteringView>
          ) : null}

          {result?.status === 'review' && observation === undefined ? (
            <EnteringView key={result.reason}>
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
            </EnteringView>
          ) : null}
        </>
      )}
    </SheetFormLayout>
  )
}
