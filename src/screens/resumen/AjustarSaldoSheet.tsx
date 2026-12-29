import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  SelectField,
  SettingsRow,
  SheetFormLayout,
} from '../../components/ui'
import { balanceReview } from '../../domain/balanceReview'
import { balanceSuggestions } from '../../domain/balanceSuggestions'
import { balanceTargets } from '../../domain/balanceTargets'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import {
  activePockets,
  isOperatingPocket,
  OPERATING_POCKET_ID,
  pocketDisplayLabel,
  pocketDisplayLabelById,
} from '../../domain/pockets'
import type { PocketId } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
  HoyStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useCommitments,
  useFinancialActions,
  useFinancialState,
  usePocketAvailability,
  useTodayISO,
} from '../../state/financialSelectors'
import { useInboxOptional } from '../../state/InboxStore'
import { useReceiptsOptional } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'
import { coverTransfer, recentPocketDebits } from './pocketReview'

type ReconcileMode = 'total' | 'pockets'

const MODE_OPTIONS: ReadonlyArray<SegmentedOption<ReconcileMode>> = [
  { value: 'total', label: 'Saldo total' },
  { value: 'pockets', label: 'Por bolsillo' },
]

export function AjustarSaldoSheet() {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const {
    reconcileBalanceToday,
    removeRecording,
    toggleOccurrencePaid,
    confirmPocketTransfer,
    recordCollectionSplit,
  } = useFinancialActions()
  const commitments = useCommitments()
  const [selection, setSelection] = useState('')
  const [error, setError] = useState<string>()
  const { colors, fonts, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()
  const navigation =
    useNavigation<
      StackNavigationProp<
        RootStackParamList & Pick<HoyStackParamList, 'MovimientoDetalle'>,
        'AjustarSaldoSheet'
      >
    >()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'AjustarSaldoSheet'>>()
  const focusId = route.params?.pocketId
  const inbox = useInboxOptional()
  const receipts = useReceiptsOptional()
  const totalField = useRef<MoneyInputHandle>(null)
  const pocketFields = useRef(new Map<PocketId, MoneyInputHandle>())

  const pockets = useMemo(
    () => activePockets(state).filter((p) => focusId === undefined || p.id === focusId),
    [state, focusId],
  )
  const focused = focusId !== undefined ? pockets[0] : undefined
  const positions = usePocketAvailability()
  const pending = focused ? positions.get(focused.id)?.committed : undefined
  const transfer = focused && coverTransfer(positions, focused.id)
  const debits = useMemo(
    () => (focused && focused.balance < 0 ? recentPocketDebits(state, focused.id, todayISO) : []),
    [focused, state, todayISO],
  )
  const openPayment = (occurrenceKey: string) =>
    navigation.replace('MovimientoDetalle', { occurrenceKey })
  const [mode, setMode] = useState<ReconcileMode>(focusId !== undefined ? 'pockets' : 'total')
  const [emptyTotal, setEmptyTotal] = useState(false)
  const [emptyPockets, setEmptyPockets] = useState<Record<string, boolean>>({})
  const [submitted, setSubmitted] = useState(false)
  const [totalEdit, setTotalEdit] = useState<number>()
  const [amounts, setAmounts] = useState<Record<PocketId, number>>({})
  const preview = balanceTargets(
    pockets,
    amounts,
    mode === 'total' ? (totalEdit ?? pockets.reduce((sum, p) => sum + p.balance, 0)) : undefined,
  )
  const currentTotal = preview.current
  const totalAmount = totalEdit ?? currentTotal
  const nextOperating =
    preview.targets[OPERATING_POCKET_ID] ?? pockets.find(isOperatingPocket)?.balance ?? 0
  const otherPocketsTotal = currentTotal - (pockets.find(isOperatingPocket)?.balance ?? 0)
  const incomplete = mode === 'total' ? emptyTotal : pockets.some((p) => emptyPockets[p.id])
  const changedIds = Object.keys(preview.targets)
  const changed = changedIds.length > 0
  const close = () => navigation.goBack()
  const { recovery, clearDraft } = useSheetDraft(
    JSON.stringify(['balance-review', todayISO, focusId, pockets.map((p) => [p.id, p.balance])]),
    { mode, totalEdit, amounts, emptyTotal, emptyPockets },
    (saved) => {
      setMode(saved.mode)
      setTotalEdit(saved.totalEdit)
      setAmounts(saved.amounts)
      setEmptyTotal(saved.emptyTotal)
      setEmptyPockets(saved.emptyPockets)
      setSubmitted(false)
      resetChoice()
    },
    incomplete || changed,
  )
  const singleId = changedIds.length === 1 ? changedIds[0] : undefined
  const reviews = useMemo(
    () =>
      singleId && !incomplete
        ? balanceReview(
            state,
            inbox?.items ?? [],
            singleId,
            preview.delta,
            todayISO,
            receipts?.items,
          )
        : [],
    [state, inbox?.items, receipts?.items, singleId, incomplete, preview.delta, todayISO],
  )
  const choices = reviews.map((item) => ({
    ...item,
    key:
      item.kind === 'duplicate' ? `duplicate:${item.occurrenceKey}` : `${item.kind}:${item.itemId}`,
    label:
      item.kind === 'duplicate'
        ? 'Posible duplicado'
        : item.kind === 'receipt'
          ? 'Comprobante'
          : 'Mensaje',
  }))
  const review = choices.find((item) => item.key === selection)

  const matches =
    incomplete || !changed
      ? []
      : balanceSuggestions(commitments, pockets, preview.targets, todayISO).filter(
          (item) =>
            !item.ruleId ||
            !state.goals?.some(
              (goal) => goal.status === 'active' && goal.vehicleRuleId === item.ruleId,
            ),
        )
  const selected = matches.find((item) => item.key === selection)
  const hasChoices = matches.length + choices.length > 0
  const adjustment = hasChoices && selection === 'adjust'
  const needsChoice = hasChoices && !selected && !adjustment && !review
  const resetChoice = () => {
    setError(undefined)
    setSelection('')
  }
  const handleSave = () => {
    if (needsChoice) return
    if (incomplete) {
      hapticNotification('warning')
      setSubmitted(true)
      return
    }
    if (review?.kind === 'inbox') {
      resetChoice()
      navigation.navigate('AnalizarMensajeSheet', { inboxItemId: review.itemId })
      return
    }
    if (review?.kind === 'receipt') {
      resetChoice()
      navigation.navigate('ComprobanteReviewSheet', { itemId: review.itemId })
      return
    }
    try {
      if (review?.kind === 'duplicate') {
        const result = removeRecording(review.occurrenceKey)
        if (!result.ok) {
          hapticNotification('error')
          setError(result.error)
          return
        }
      } else if (selected) {
        const amount = Math.abs(selected.remainingAmount ?? selected.amount)
        const result =
          selected.source === 'transfer' && selected.transferId
            ? confirmPocketTransfer(selected.transferId)
            : selected.source === 'receivable' && selected.receivableId
              ? recordCollectionSplit({
                  amount,
                  dateISO: todayISO,
                  affectsCash: true,
                  pocketId: selected.pocketId,
                  allocations: [{ receivableId: selected.receivableId, amount }],
                })
              : toggleOccurrencePaid(selected.key, true, true, todayISO)
        if (!result.ok) {
          hapticNotification('error')
          setError(result.error ?? 'No se pudo confirmar el movimiento.')
          return
        }
      } else if (changed) {
        reconcileBalanceToday({ pocketBalances: preview.targets })
      }
    } catch (cause) {
      hapticNotification('error')
      setError(cause instanceof RangeError ? cause.message : 'No se pudo actualizar el saldo.')
      return
    }
    clearDraft()
    hapticNotification('success')
    navigation.goBack()
  }

  const actionTitle = () => {
    if (review?.kind === 'inbox') return 'Revisar mensaje'
    if (review?.kind === 'receipt') return 'Revisar comprobante'
    if (review?.kind === 'duplicate') return 'Eliminar una copia'
    if (!changed && !incomplete) return 'Listo'
    if (selected?.source === 'receivable') return 'Confirmar cobro'
    if (selected?.direction === 'in') return 'Confirmar ingreso'
    if (selected?.direction === 'move') return 'Confirmar traslado'
    if (selected) return 'Confirmar pago'
    return adjustment ? 'Solo ajustar saldo' : 'Guardar saldo'
  }
  const comparison = [
    { label: 'Saldo registrado', amount: formatCOP(currentTotal) },
    ...(mode === 'pockets' && !focused
      ? [{ label: 'Nuevo total', amount: formatCOP(preview.nextTotal) }]
      : []),
    { label: 'Diferencia', amount: formatCOP(preview.delta, { signed: true }) },
  ]
  const emptyError = 'Escribe el saldo. Puedes ingresar $0.'

  return (
    <SheetFormLayout
      title={focused ? pocketDisplayLabel(focused) : 'Ajustar saldo'}
      subtitle={
        !pockets.length
          ? 'Este bolsillo ya no está disponible.'
          : review?.kind === 'duplicate'
            ? `Se eliminará una anotación de ${review.title} por ${formatCOP(review.amount)} del ${formatSpanishDate(review.dateISO, 'short')}.`
            : hasChoices && !adjustment
              ? 'Encontramos posibles explicaciones. Revisa una o elige solo ajustar el saldo.'
              : changed && !incomplete
                ? 'No cuenta como ingreso ni gasto.'
                : pending
                  ? `Saldo ${formatCOP(currentTotal)} · Pagos pendientes ${formatCOP(pending)}`
                  : `Saldo registrado · ${formatCOP(currentTotal)}`
      }
      bottomInset={insets.bottom}
      keyboardInset={keyboardInset}
      onClose={close}
      recovery={recovery}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cancelar" variant="secondary" onPress={close} />
          <Button
            title={actionTitle()}
            disabled={needsChoice}
            variant={review?.kind === 'duplicate' ? 'destructive' : 'primary'}
            layout={{ flex: 1 }}
            onPress={handleSave}
          />
        </View>
      }
    >
      {focusId === undefined && pockets.length > 1 ? (
        <SegmentedControl<ReconcileMode>
          options={MODE_OPTIONS}
          value={mode}
          onChange={(value) => {
            resetChoice()
            setSubmitted(false)
            setMode(value)
          }}
          fullWidth
        />
      ) : null}

      {mode === 'total' ? (
        <MoneyInput
          allowNegative
          ref={totalField}
          onEmptyChange={setEmptyTotal}
          error={submitted && emptyTotal ? emptyError : undefined}
          label="Saldo real *"
          value={totalAmount}
          onChangeValue={(value) => {
            resetChoice()
            setTotalEdit(value)
          }}
          initialEmptyIfZero={emptyTotal || totalAmount !== 0}
          hint={
            pockets.length > 1
              ? `Mantiene tus otros bolsillos (${formatCOP(otherPocketsTotal)}) y ajusta tu Cuenta operativa.`
              : undefined
          }
        />
      ) : (
        <View layout={{ gap: spacing.md }}>
          {pockets.map((pocket) => (
            <MoneyInput
              key={pocket.id}
              allowNegative
              ref={(field) => {
                if (field) pocketFields.current.set(pocket.id, field)
                else pocketFields.current.delete(pocket.id)
              }}
              onEmptyChange={(empty) =>
                setEmptyPockets((previous) => ({ ...previous, [pocket.id]: empty }))
              }
              error={submitted && emptyPockets[pocket.id] ? emptyError : undefined}
              label={focused ? 'Saldo real' : pocketDisplayLabel(pocket)}
              value={amounts[pocket.id] ?? pocket.balance}
              onChangeValue={(value) => {
                resetChoice()
                setAmounts((previous) => ({ ...previous, [pocket.id]: value }))
              }}
              initialEmptyIfZero={
                emptyPockets[pocket.id] || (amounts[pocket.id] ?? pocket.balance) !== 0
              }
            />
          ))}
        </View>
      )}

      {!incomplete && !changed && transfer ? (
        <SettingsRow
          title="Registrar transferencia"
          subtitle={`${formatCOP(transfer.amount)} desde ${pocketDisplayLabelById(state, transfer.from)}`}
          isLast
          onPress={() => navigation.replace('TransferirBolsillosSheet', { prefill: transfer })}
        />
      ) : null}
      {!incomplete && !changed && debits.length ? (
        <View>
          <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
            Últimas salidas
          </Text>
          {debits.map(({ id, title, date, delta, occurrenceKey }, index) => (
            <SettingsRow
              key={id}
              title={title}
              subtitle={`${formatSpanishDate(date, 'short')} · ${formatCOP(delta)}`}
              isLast={index === debits.length - 1}
              onPress={occurrenceKey ? () => openPayment(occurrenceKey) : undefined}
            />
          ))}
        </View>
      ) : null}
      {!incomplete && changed && mode === 'total' && nextOperating < 0 ? (
        <Card variant="warning" padding={spacing.md}>
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            Tu cuenta operativa quedará en sobregiro ({formatCOP(nextOperating)}). Si retiraste de
            otro bolsillo, usa «Por bolsillo».
          </Text>
        </Card>
      ) : null}

      {!incomplete && changed ? (
        <View layout={{ gap: spacing.sm }}>
          {comparison.map(({ label, amount }) => (
            <View
              key={label}
              layout={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: spacing.xs,
              }}
            >
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {label}
              </Text>
              <Text
                color={colors.onSurface}
                font={fonts.tabularBold}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
              >
                {amount}
              </Text>
            </View>
          ))}
          {mode === 'total' && pockets.length > 1 ? (
            <Text
              {...typography.bodySm}
              color={nextOperating < 0 ? colors.error : colors.onSurfaceVariant}
            >
              {`Cuenta operativa · ${formatCOP(nextOperating)}`}
            </Text>
          ) : null}
        </View>
      ) : null}
      {hasChoices ? (
        <SelectField
          label="¿Qué podría explicar la diferencia?"
          onOpen={() => {
            totalField.current?.blur()
            for (const field of pocketFields.current.values()) field.blur()
          }}
          value={selected?.key ?? review?.key ?? (adjustment ? 'adjust' : '')}
          options={[
            { value: '', label: 'Elegir' },
            ...matches.map((item) => {
              const debtor = item.receivableId
                ? state.receivables.find((row) => row.id === item.receivableId)?.debtor
                : undefined
              return {
                value: item.key,
                label: debtor ? `${debtor} · ${item.title}` : item.title,
                detail: `${formatSpanishDate(item.scheduledDateISO, 'short')} · ${formatCOP(Math.abs(item.remainingAmount ?? item.amount))}`,
              }
            }),
            ...choices.map((item) => ({
              value: item.key,
              label: `${item.label} · ${item.title}`,
              detail: `${formatSpanishDate(item.dateISO, 'short')} · ${formatCOP(item.amount)}`,
            })),
            { value: 'adjust', label: 'Solo ajustar saldo', detail: 'Conservar los movimientos' },
          ]}
          onChange={(value) => {
            setError(undefined)
            setSelection(value)
          }}
          hint={
            needsChoice
              ? matches.length + choices.length === 1
                ? matches[0]
                  ? `Posible coincidencia · ${matches[0].title}`
                  : `${choices[0]?.label}${choices[0]?.kind === 'duplicate' ? '' : ' pendiente'} · ${choices[0]?.title}`
                : `${matches.length + choices.length} posibles coincidencias`
              : undefined
          }
        />
      ) : null}
      {error ? (
        <Text {...typography.bodySm} color={colors.error}>
          {error}
        </Text>
      ) : null}
    </SheetFormLayout>
  )
}
