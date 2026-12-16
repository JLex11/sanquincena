import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EmptyStateCard, SelectField } from '../../components/ui'
import { AdaptiveListDetail, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { movementIcon } from '../../components/ui/TabSurface'
import {
  expenseCategory,
  expenseCategoryChoices,
  UNCATEGORIZED,
} from '../../domain/expenseCategory'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { frequencyLabel } from '../../domain/frequency'
import { movementBalance, recordedBalances } from '../../domain/movementBalance'
import { OPERATING_POCKET_ID, pocketDisplayLabelById, pocketName } from '../../domain/pockets'
import { editableRecording, historicalPayment } from '../../domain/recordedEdit'
import type { OccurrenceException, TimelineEvent } from '../../domain/types'
import { hapticImpact } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
  TimelineStackParamList,
} from '../../navigation/types'
import {
  useBudgets,
  useFinancialActions,
  useFinancialState,
  useProjection,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  DetailRow,
  type DetailRowProps,
  MovementAmount,
  MovementHeading,
  MovementPage,
  MovementRow,
} from '../movements/MovementPresentation'
import { LineaTemporalScreen } from './LineaTemporalScreen'

export interface MovimientoDetalleScreenProps {
  navigation?: StackNavigationProp<TimelineStackParamList, 'MovimientoDetalle'>
  route?: ScreenRouteProp<TimelineStackParamList, 'MovimientoDetalle'>
}

function getSourceBadgeLabel(event: TimelineEvent): string {
  switch (event.source) {
    case 'yield':
      return 'Rendimiento estimado'
    case 'card_purchase':
      return 'Compra con tarjeta'
    case 'debt':
      return 'Cuota deuda'
    case 'receivable':
      return 'Por cobrar'
    case 'transfer':
      return 'Entre bolsillos'
    default:
      return event.category
  }
}

function hasPartialFields(event: TimelineEvent): boolean {
  return (
    event.expectedAmount !== undefined ||
    event.paidAmount !== undefined ||
    event.remainingAmount !== undefined
  )
}

export function MovimientoDetalleScreen({
  navigation: propNavigation,
  route: propRoute,
}: MovimientoDetalleScreenProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<TimelineStackParamList, 'MovimientoDetalle'>>()
  const hookRoute = useRoute<ScreenRouteProp<TimelineStackParamList, 'MovimientoDetalle'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute

  const { occurrenceKey } = route.params
  const { supportsTwoPanes } = useAdaptiveLayout()
  const stack = navigation.getState()
  const origin = stack.routes[stack.routes.findIndex((item) => item.key === route.key) - 1]
  const select = useCallback(
    (key: string) => navigation.setParams({ occurrenceKey: key }),
    [navigation],
  )
  const detail = (
    <MovementDetail
      key={occurrenceKey}
      occurrenceKey={occurrenceKey}
      navigation={navigation}
      standalone={origin?.name !== 'LineaTemporalHome'}
    />
  )
  if (origin?.name !== 'LineaTemporalHome') return detail
  // NitroUI's NavigationRoute keeps params as the union of all routes, even after narrowing name.
  const timeline = origin as ScreenRouteProp<TimelineStackParamList, 'LineaTemporalHome'>
  return (
    <AdaptiveListDetail
      focusDetail
      enabled={supportsTwoPanes}
      list={
        <LineaTemporalScreen route={timeline} onSelectEvent={select} selectedKey={occurrenceKey} />
      }
      detail={detail}
    />
  )
}

function MovementDetail({
  navigation,
  occurrenceKey,
  standalone,
}: {
  navigation: StackNavigationProp<TimelineStackParamList, 'MovimientoDetalle'>
  occurrenceKey: string
  standalone: boolean
}) {
  const { colors, spacing, typography } = useTheme()
  const [operationError, setOperationError] = useState<string | undefined>()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const todayISO = useTodayISO()
  const state = useFinancialState()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const fullYearProjection = useProjection('year')
  const projection = useProjection()
  const {
    setPaidExpenseCategory,
    removeRecording,
    toggleOccurrencePaid,
    setOccurrenceException,
    removeOccurrenceException,
    markReceivableCollected,
    reverseLastOccurrencePartialPayment,
  } = useFinancialActions()

  const event =
    fullYearProjection.timelineEvents.find((e) => e.key === occurrenceKey) ??
    projection.timelineEvents.find((e) => e.key === occurrenceKey) ??
    historicalPayment(state, occurrenceKey)

  const rule = event?.ruleId ? state.rules.find((r) => r.id === event.ruleId) : undefined
  const budgets = useBudgets()
  const balances = useMemo(
    () => (event?.paid ? recordedBalances(state) : undefined),
    [event?.paid, state],
  )
  const exceptionKey = event?.ruleId ? `${event.ruleId}:${event.originalDateISO}` : undefined
  const existingException = exceptionKey ? state.exceptions[exceptionKey] : undefined
  const receivable = event?.receivableId
    ? state.receivables.find((r) => r.id === event.receivableId)
    : undefined

  useLayoutEffect(() => {
    navigation.setOptions({
      sharedElementId: `event-${occurrenceKey}`,
      title: event ? event.title : 'Detalle del movimiento',
    })
  }, [navigation, occurrenceKey, event])

  const handleTogglePaid = useCallback(() => {
    if (event?.source !== 'rule' || !event.ruleId || (event.skipped && !event.paid)) {
      return
    }
    const origKey = `${event.ruleId}:${event.originalDateISO}`
    if (
      !event.paid &&
      (event.kind === 'income' ||
        state.goals?.some(
          (goal) => goal.status === 'active' && goal.vehicleRuleId === event.ruleId,
        ))
    ) {
      rootNavigation.navigate('MarcarPagoSheet', {
        occurrenceKey: origKey,
        fallbackTitle: event.title,
        fallbackAmount: Math.abs(event.amount),
        fallbackDateISO: event.scheduledDateISO,
      })
      return
    }
    hapticImpact('medium')
    toggleOccurrencePaid(origKey, !event.paid)
  }, [event, toggleOccurrencePaid, state.goals, rootNavigation])

  const handleToggleSkipped = useCallback(() => {
    if (event?.source !== 'rule' || !event.ruleId || !exceptionKey || event.paid) {
      return
    }
    if (hasPartialFields(event)) {
      return
    }
    if (event.skipped) {
      const hasOtherOverrides =
        existingException !== undefined &&
        (existingException.overrideAmount !== undefined ||
          existingException.overrideDateISO !== undefined ||
          existingException.overrideTitle !== undefined)
      if (hasOtherOverrides && existingException) {
        const nextException: OccurrenceException = {
          key: existingException.key,
          ruleId: existingException.ruleId,
          originalDateISO: existingException.originalDateISO,
          ...(existingException.overrideAmount !== undefined
            ? { overrideAmount: existingException.overrideAmount }
            : {}),
          ...(existingException.overrideDateISO !== undefined
            ? { overrideDateISO: existingException.overrideDateISO }
            : {}),
          ...(existingException.overrideTitle !== undefined
            ? { overrideTitle: existingException.overrideTitle }
            : {}),
        }
        const result = setOccurrenceException(nextException)
        setOperationError(result.ok ? undefined : result.error)
      } else {
        const result = removeOccurrenceException(exceptionKey)
        setOperationError(result.ok ? undefined : result.error)
      }
      return
    }

    const nextException: OccurrenceException = {
      key: exceptionKey,
      ruleId: event.ruleId,
      originalDateISO: event.originalDateISO,
      skipped: true,
      ...(existingException?.overrideAmount !== undefined
        ? { overrideAmount: existingException.overrideAmount }
        : {}),
      ...(existingException?.overrideDateISO !== undefined
        ? { overrideDateISO: existingException.overrideDateISO }
        : {}),
      ...(existingException?.overrideTitle !== undefined
        ? { overrideTitle: existingException.overrideTitle }
        : {}),
    }
    const result = setOccurrenceException(nextException)
    setOperationError(result.ok ? undefined : result.error)
  }, [event, exceptionKey, existingException, setOccurrenceException, removeOccurrenceException])

  const handleEditOccurrence = useCallback(() => {
    if (event?.source !== 'rule' || !event.ruleId || event.paid) {
      return
    }
    if (hasPartialFields(event)) {
      return
    }
    navigation.navigate('ExcepcionPuntualSheet', {
      ruleId: event.ruleId,
      originalDateISO: event.originalDateISO,
    })
  }, [event, navigation])

  const handleRegisterPartial = useCallback(() => {
    if (event?.source !== 'rule' || !event.ruleId || event.paid) {
      return
    }
    navigation.navigate('PagoParcialSheet', {
      occurrenceKey: `${event.ruleId}:${event.originalDateISO}`,
    })
  }, [event, navigation])

  const handleReverseLastPartial = useCallback(() => {
    if (event?.source !== 'rule' || !event.ruleId) {
      return
    }
    const result = reverseLastOccurrencePartialPayment(`${event.ruleId}:${event.originalDateISO}`)
    setOperationError(
      result.ok ? undefined : (result.error ?? 'No se pudo deshacer el último pago parcial.'),
    )
  }, [event, reverseLastOccurrencePartialPayment])

  const handleRestoreRule = useCallback(() => {
    if (!exceptionKey || event?.paid) return
    const result = removeOccurrenceException(exceptionKey)
    setOperationError(result.ok ? undefined : result.error)
  }, [event?.paid, exceptionKey, removeOccurrenceException])

  const handleMarkReceivableCollected = useCallback(
    (addToOperating: boolean) => {
      if (!event?.receivableId) return
      markReceivableCollected(event.receivableId, true, addToOperating)
      navigation.goBack()
    },
    [event?.receivableId, markReceivableCollected, navigation],
  )

  const onBack = () => navigation.goBack()
  if (!event)
    return (
      <MovementPage title="Movimiento" onBack={onBack}>
        <EmptyStateCard
          title="Movimiento no encontrado"
          description="Este movimiento ya no aparece en tu proyección."
          primaryAction={{ label: 'Volver', onPress: onBack }}
        />
      </MovementPage>
    )
  const eventHasPartials = hasPartialFields(event)
  const hasIncompletePartials = eventHasPartials && !event.paid
  const hasReceivedPartial = Math.abs(event.paidAmount ?? 0) > 0

  const formattedAmount = event.historicalAmountUnknown
    ? 'Monto anterior no disponible'
    : event.kind === 'transfer'
      ? formatCOP(event.amount)
      : formatCOP(event.amount, { signed: true })
  const amountColor =
    event.skipped || event.paid
      ? colors.onSurfaceVariant
      : event.kind === 'income'
        ? colors.primary
        : colors.onSurface

  const fromPocketName = pocketName(state, event.pocketId)
  const transferFromPocketLabel = pocketDisplayLabelById(state, event.pocketId)
  const transferToPocketLabel = event.toPocketId
    ? pocketDisplayLabelById(state, event.toPocketId)
    : undefined
  const pocketValue =
    event.source === 'transfer' && transferToPocketLabel
      ? `${transferFromPocketLabel} → ${transferToPocketLabel}`
      : fromPocketName

  const isDeferred = !event.paid && event.scheduledDateISO !== event.dateISO
  const hasOverriddenDate = event.scheduledDateISO !== event.originalDateISO
  const baseRuleSignedAmount = rule
    ? rule.kind === 'income'
      ? rule.amount
      : -rule.amount
    : undefined
  const hasOverriddenAmount =
    rule !== undefined &&
    !event.historicalAmountUnknown &&
    baseRuleSignedAmount !== undefined &&
    !eventHasPartials &&
    (event.skipped || Math.round(event.amount) !== Math.round(baseRuleSignedAmount))

  const paidKey = exceptionKey ?? occurrenceKey
  const recording = event.paid ? editableRecording(state, paidKey) : undefined
  const noun = event.kind === 'expense' ? 'gasto' : 'ingreso'
  const paidSnapshot = event.paid ? state.paidOccurrenceSnapshots?.[paidKey] : undefined
  const paidDate =
    paidSnapshot && !paidSnapshot.paidDateEstimated ? paidSnapshot.paidAtISO : undefined
  const canClassify =
    event.kind === 'expense' &&
    event.paid &&
    state.paidOccurrenceSnapshots?.[paidKey]?.kind === 'expense'
  const detailRows: DetailRowProps[] = [{ label: 'Bolsillo', value: pocketValue, icon: 'wallet' }]

  if (rule && !recording) {
    detailRows.push({
      label: event.paid ? 'Frecuencia actual' : 'Frecuencia',
      value: frequencyLabel(rule.frequency),
      icon: 'repeat',
    })
  }

  if (hasOverriddenDate) {
    detailRows.push({
      label: 'Fecha original',
      value: formatSpanishDate(event.originalDateISO, 'medium'),
    })
  }

  if (isDeferred) {
    detailRows.push({
      label: 'Impacto en proyección',
      value: formatSpanishDate(event.dateISO, 'medium'),
    })
  }

  if (hasOverriddenAmount && baseRuleSignedAmount !== undefined) {
    detailRows.push({
      label: 'Monto programado',
      value: formatCOP(baseRuleSignedAmount, { signed: true }),
      tabular: true,
    })
  }

  if (eventHasPartials) {
    const expectedSigned = event.expectedAmount ?? event.amount
    const receivedSigned = event.paidAmount ?? 0
    const remainingSigned = event.remainingAmount ?? expectedSigned - receivedSigned
    detailRows.push(
      {
        label: 'Monto programado',
        value: formatCOP(expectedSigned, { signed: true }),
        tabular: true,
      },
      {
        label: event.kind === 'income' ? 'Recibido' : 'Pagado',
        value: formatCOP(receivedSigned, { signed: true }),
        tabular: true,
      },
      {
        label: 'Falta',
        value: formatCOP(remainingSigned, { signed: true }),
        tabular: true,
      },
    )
  }

  if (event.source === 'card_purchase') {
    const n = event.installmentsTotal ?? 1
    detailRows.push({
      label: 'Cuotas',
      value: n === 1 ? '1 cuota' : `${n} cuotas`,
    })
  }

  if (event.source === 'debt') {
    detailRows.push(
      {
        label: 'Capital',
        value: formatCOP(event.principalAmount ?? 0),
        tabular: true,
      },
      {
        label: 'Intereses',
        value: formatCOP(event.interestAmount ?? 0),
        tabular: true,
      },
    )
  }

  if (event.source === 'receivable' && receivable) {
    detailRows.push({
      label: 'Deudor',
      value: receivable.debtor,
    })
  }

  const after = movementBalance(event, balances)
  if (after !== undefined)
    detailRows.push({
      label: event.paid ? 'Saldo al registrarlo' : 'Saldo proyectado',
      value: formatCOP(after),
      icon: 'trendUp',
      tabular: true,
    })
  const isRule = event.source === 'rule' && Boolean(event.ruleId)
  const status = event.skipped
    ? event.paid
      ? 'Omitido · Pagado'
      : 'Omitido'
    : event.paid
      ? event.kind === 'income'
        ? 'Recibido'
        : 'Pagado'
      : hasIncompletePartials
        ? 'Pago parcial'
        : isRule
          ? 'Pendiente'
          : undefined
  const description = [
    isDeferred ? 'Fecha prevista' : undefined,
    formatSpanishDate(paidDate ?? event.scheduledDateISO),
    isRule ? undefined : getSourceBadgeLabel(event),
    status,
    event.isException ? 'Excepción' : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
  const canCollect = event.source === 'receivable' && receivable && !receivable.collected
  let explanation: string | undefined
  if (event.source === 'yield') {
    explanation = `Rendimiento diario estimado de «${fromPocketName}», calculado con la tasa E.A. y capitalización compuesta. El valor real depende de las condiciones de tu entidad financiera.`
  } else if (event.source === 'debt') {
    explanation =
      'Esta cuota proviene del plan de amortización de tu deuda. El reparto entre capital e intereses se calcula con la tasa E.A. y las cuotas se detienen automáticamente al llegar a cero.'
  } else if (event.source === 'transfer') {
    explanation = `Transferencia interna entre «${transferFromPocketLabel}» y «${transferToPocketLabel ?? 'otro bolsillo'}». Mueve liquidez entre bolsillos sin alterar tu saldo neto total.`
  } else if (canCollect) {
    explanation = `Al marcar este préstamo como cobrado, se sumará a tu saldo en ${pocketName(state, OPERATING_POCKET_ID)} hoy. Si ya está reflejado en el saldo conciliado, elige «Ya incluido en mi saldo».`
  } else if (isRule) {
    if (hasIncompletePartials)
      explanation = 'Para editar u omitir este movimiento, deshaz primero los pagos parciales.'
    else if (event.paid)
      explanation = eventHasPartials
        ? 'Marcar como pendiente deshace todos los pagos de este movimiento.'
        : undefined
    else if (!event.skipped)
      explanation =
        'Marcar como pagado aplica el movimiento al bolsillo hoy. Si ya está reflejado en el saldo conciliado, elige «Ya incluido en mi saldo».'
  }
  return (
    <MovementPage
      title="Movimiento"
      onBack={onBack}
      standalone={standalone}
      hero={
        <>
          <SharedElement id={`event-${occurrenceKey}`}>
            <MovementAmount
              label={event.title}
              icon={
                event.kind === 'transfer'
                  ? 'transfer'
                  : movementIcon(
                      event.title,
                      event.category,
                      event.kind === 'income' ? 'in' : 'out',
                    )
              }
              amount={formattedAmount}
              color={amountColor}
              description={description}
            />
          </SharedElement>
          {recording ? (
            <Button
              title={`Editar ${noun}`}
              fullWidth
              onPress={() =>
                rootNavigation.navigate('MovimientoFormSheet', { ruleId: recording.id })
              }
            />
          ) : isRule || canCollect ? (
            <Button
              title={
                canCollect
                  ? 'Marcar como cobrado'
                  : event.paid
                    ? 'Marcar como pendiente'
                    : eventHasPartials
                      ? 'Registrar pago parcial'
                      : event.kind === 'income'
                        ? 'Confirmar ingreso'
                        : 'Marcar como pagado'
              }
              leftIcon={
                <Icon
                  name={event.paid ? 'clock' : 'check'}
                  layout={{ width: 18, height: 18 }}
                  resizeMode="contain"
                  style={{ tintColor: colors.onPrimary }}
                />
              }
              fullWidth
              disabled={isRule && event.skipped && !event.paid}
              onPress={
                canCollect
                  ? () => handleMarkReceivableCollected(true)
                  : event.paid || !eventHasPartials
                    ? handleTogglePaid
                    : handleRegisterPartial
              }
            />
          ) : null}
          {operationError ? (
            <Text color={colors.error} {...typography.bodySm}>
              {operationError}
            </Text>
          ) : null}
        </>
      }
    >
      <MovementHeading title="Desglose" />
      {canClassify ? (
        <SelectField
          label="Categoría"
          options={expenseCategoryChoices(budgets, event.category).map((label) => ({
            label,
            value: label,
          }))}
          value={expenseCategory(event.category)}
          onChange={(value) => setPaidExpenseCategory(paidKey, value)}
        />
      ) : (
        <DetailRow
          label={event.historicalDetailsUnknown ? 'Categoría actual' : 'Categoría'}
          value={
            event.kind === 'expense'
              ? expenseCategory(event.category)
              : event.category || UNCATEGORIZED
          }
          icon="bookmark"
        />
      )}
      {detailRows.map((row) => (
        <DetailRow key={row.label} {...row} />
      ))}
      <View
        layout={{ height: 1, marginBottom: spacing.xl }}
        style={{ background: colors.outlineVariant }}
      />
      {recording ? (
        <View layout={{ marginTop: spacing.md }}>
          <MovementRow
            title={`Repetir ${noun}`}
            icon="repeat"
            onPress={() =>
              rootNavigation.navigate('MovimientoFormSheet', {
                recordedKind: recording.kind,
                draft: {
                  title: recording.title,
                  kind: recording.kind,
                  amount: recording.amount,
                  pocketId: recording.pocketId,
                  category: recording.category,
                  startDateISO: todayISO,
                  frequency: 'once',
                  provenance: {},
                  ambiguousAmount: false,
                },
              })
            }
          />
          <MovementRow title="Marcar como pendiente" icon="clock" onPress={handleTogglePaid} />
          {confirmDelete ? (
            <View layout={{ gap: spacing.sm }}>
              <Text {...typography.bodyMd} color={colors.onSurface}>
                {state.paidOccurrenceAdjustments?.[paidKey]?.amount
                  ? `¿Eliminar este ${noun}? Se revertirá el cambio en tu saldo.`
                  : `¿Eliminar este ${noun}? Tu saldo no cambiará.`}
              </Text>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  variant="secondary"
                  title="Cancelar"
                  layout={{ flex: 1 }}
                  onPress={() => setConfirmDelete(false)}
                />
                <Button
                  variant="destructive"
                  title="Eliminar"
                  layout={{ flex: 1 }}
                  onPress={() => {
                    const result = removeRecording(paidKey)
                    if (result.ok) navigation.goBack()
                    else setOperationError(result.error)
                  }}
                />
              </View>
            </View>
          ) : (
            <Button
              title={`Eliminar ${noun}`}
              variant="destructiveGhost"
              onPress={() => setConfirmDelete(true)}
            />
          )}
        </View>
      ) : null}
      {event.historicalDetailsUnknown ? (
        <Text
          {...typography.bodySm}
          color={colors.onSurfaceVariant}
          layout={{ marginBottom: spacing.md }}
        >
          Este pago antiguo no conserva todos sus detalles. La descripción y categoría pueden
          corresponder a la programación actual.
        </Text>
      ) : null}
      {isRule && !event.paid && !event.skipped && !eventHasPartials ? (
        <>
          <MovementHeading title="Otras formas de registrar" />
          <MovementRow title="Registrar pago parcial" icon="loan" onPress={handleRegisterPartial} />
          <MovementRow
            title="Ya incluido en mi saldo"
            icon="checkCircle"
            onPress={() => {
              hapticImpact('medium')
              toggleOccurrencePaid(`${event.ruleId}:${event.originalDateISO}`, true, false)
            }}
          />
        </>
      ) : null}
      {canCollect ? (
        <MovementRow
          title="Ya incluido en mi saldo"
          icon="checkCircle"
          onPress={() => handleMarkReceivableCollected(false)}
        />
      ) : null}
      {isRule && hasReceivedPartial ? (
        <MovementRow
          title="Deshacer último pago parcial"
          icon="repeat"
          onPress={handleReverseLastPartial}
        />
      ) : null}
      {isRule && !event.paid ? (
        <View layout={{ marginTop: spacing.lg }}>
          <MovementHeading title="Solo para esta fecha" />
          <MovementRow
            title="Editar solo esta vez"
            icon="edit"
            disabled={hasIncompletePartials}
            onPress={handleEditOccurrence}
          />
          <MovementRow
            title={event.skipped ? 'Incluir esta vez' : 'Omitir esta vez'}
            icon={event.skipped ? 'plus' : 'arrowRight'}
            disabled={hasIncompletePartials}
            onPress={handleToggleSkipped}
          />
          {event.isException ? (
            <MovementRow
              title="Restaurar original"
              icon="repeat"
              disabled={hasIncompletePartials}
              onPress={handleRestoreRule}
            />
          ) : null}
        </View>
      ) : null}
      {explanation ? (
        <Text
          color={colors.onSurfaceVariant}
          {...typography.bodySm}
          layout={{ marginTop: spacing.md }}
        >
          {explanation}
        </Text>
      ) : null}
    </MovementPage>
  )
}
