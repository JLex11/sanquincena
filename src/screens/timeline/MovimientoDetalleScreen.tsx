import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EmptyStateCard, type FloatingHeaderAction, SelectField } from '../../components/ui'
import { AdaptiveListDetail, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { movementIcon } from '../../components/ui/TabSurface'
import {
  expenseCategory,
  expenseCategoryChoices,
  UNCATEGORIZED,
} from '../../domain/expenseCategory'
import { addDaysISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { frequencyLabel } from '../../domain/frequency'
import { movementBalance, recordedBalances } from '../../domain/movementBalance'
import {
  getPocket,
  OPERATING_POCKET_ID,
  pocketDisplayLabelById,
  pocketImpact,
  pocketName,
} from '../../domain/pockets'
import {
  editablePayment,
  editableRecording,
  historicalPayment,
  paymentChanges,
} from '../../domain/recordedEdit'
import type { OccurrenceException, TimelineEvent } from '../../domain/types'
import { vehiclePaymentSource } from '../../domain/vehicleGoalActions'
import { hapticNotification, hapticSelection } from '../../native/haptics'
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
import { MovementCalendar } from '../movements/MovementPickers'
import {
  DetailRow,
  type DetailRowProps,
  MovementAmount,
  MovementHeading,
  MovementPage,
  MovementRow,
} from '../movements/MovementPresentation'
import { LineaTemporalScreen } from './LineaTemporalScreen'
import { overdueExpense, postponeExpense, skippedRuleDetail } from './overdueRule'
import { timelineLedgerEntry } from './timelineHistory'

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
  const [confirmation, setConfirmation] = useState<'delete' | 'pending' | 'partial'>()
  const reversing = useRef(false)
  const [postponing, setPostponing] = useState(false)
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
    historicalPayment(state, occurrenceKey) ??
    skippedRuleDetail(state, occurrenceKey)
  const entry = event ? undefined : timelineLedgerEntry(state, occurrenceKey)

  const rule = event?.ruleId ? state.rules.find((r) => r.id === event.ruleId) : undefined
  const budgets = useBudgets()
  const balances = useMemo(
    () => (event?.paid ? recordedBalances(state, event.pocketId) : undefined),
    [event?.paid, event?.pocketId, state],
  )
  const exceptionKey = event?.ruleId ? `${event.ruleId}:${event.originalDateISO}` : undefined
  const existingException = exceptionKey ? state.exceptions[exceptionKey] : undefined
  const hasOverrides =
    existingException?.overrideAmount !== undefined ||
    existingException?.overrideDateISO !== undefined ||
    existingException?.overrideTitle !== undefined
  const receivable = event?.receivableId
    ? state.receivables.find((r) => r.id === event.receivableId)
    : undefined

  useLayoutEffect(() => {
    navigation.setOptions({
      sharedElementId: `event-${occurrenceKey}`,
      title: event?.title ?? entry?.title ?? 'Detalle del movimiento',
    })
  }, [navigation, occurrenceKey, event?.title, entry?.title])

  const handleTogglePaid = useCallback(() => {
    if (event?.source !== 'rule' || !event.ruleId || (event.skipped && !event.paid)) {
      return
    }
    const origKey = `${event.ruleId}:${event.originalDateISO}`
    if (!event.paid) {
      rootNavigation.navigate('MarcarPagoSheet', {
        occurrenceKey: origKey,
        fallbackTitle: event.title,
        fallbackAmount: Math.abs(event.amount),
        fallbackDateISO: event.scheduledDateISO,
      })
      return
    }
    setOperationError(undefined)
    hapticNotification('warning')
    setConfirmation('pending')
  }, [event, rootNavigation])

  const handleToggleSkipped = useCallback(() => {
    if (event?.source !== 'rule' || !event.ruleId || !exceptionKey || event.paid) {
      return
    }
    if (hasPartialFields(event)) {
      return
    }
    const nextException: OccurrenceException = {
      ...existingException,
      key: exceptionKey,
      ruleId: event.ruleId,
      originalDateISO: event.originalDateISO,
    }
    if (event.skipped) delete nextException.skipped
    else nextException.skipped = true
    const result =
      event.skipped && !hasOverrides
        ? removeOccurrenceException(exceptionKey)
        : setOccurrenceException(nextException)
    setOperationError(result.ok ? undefined : result.error)
  }, [
    event,
    exceptionKey,
    existingException,
    hasOverrides,
    setOccurrenceException,
    removeOccurrenceException,
  ])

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
  if (entry) {
    const transfer = entry.kind === 'pocket_transfer'
    const deltas = Object.entries(entry.pocketDeltas ?? {}).filter(([, delta]) => delta !== 0)
    const amount = transfer
      ? deltas.reduce((total, [, delta]) => total + Math.max(0, delta), 0)
      : entry.amount
    const date = formatSpanishDate(entry.effectiveDateISO)
    return (
      <MovementPage
        title="Movimiento"
        onBack={onBack}
        standalone={standalone}
        hero={
          <SharedElement id={`event-${occurrenceKey}`}>
            <MovementAmount
              label={entry.title}
              icon={
                transfer
                  ? 'transfer'
                  : movementIcon(entry.title, entry.category, amount > 0 ? 'in' : 'out')
              }
              amount={formatCOP(amount, { signed: !transfer })}
              color={colors.onSurfaceVariant}
              description={entry.estimatedDate ? `${date} · Fecha estimada` : date}
            />
          </SharedElement>
        }
      >
        <MovementHeading title="Detalle del registro" />
        {entry.category ? (
          <DetailRow label="Categoría" value={entry.category} icon="receipt" />
        ) : null}
        {entry.recordedDateISO !== entry.effectiveDateISO ? (
          <DetailRow label="Registrado el" value={formatSpanishDate(entry.recordedDateISO)} />
        ) : null}
        {deltas.map(([id, delta]) => (
          <DetailRow
            key={id}
            label={pocketDisplayLabelById(state, id)}
            value={formatCOP(delta, { signed: true })}
            icon="wallet"
            tabular
          />
        ))}
        {!entry.cashAffected ? (
          <DetailRow label="Bolsillos" value="Sin cambios" icon="wallet" />
        ) : null}
      </MovementPage>
    )
  }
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
  const overdue = overdueExpense(event, todayISO)
  if (postponing && overdue && !eventHasPartials) {
    const cancel = () => {
      setPostponing(false)
      setOperationError(undefined)
    }
    return (
      <MovementPage title="¿Cuándo pagarás?" onBack={cancel} standalone={standalone}>
        <MovementHeading title={event.title} />
        <MovementCalendar
          value={addDaysISO(todayISO, 1)}
          today={todayISO}
          showQuickDays={false}
          onMonthChange={() => setOperationError(undefined)}
          onSelect={(date) => {
            const next = postponeExpense(event, existingException, todayISO, date)
            if (!next) {
              setOperationError('Elige hoy o una fecha posterior.')
              return
            }
            const result = setOccurrenceException(next)
            if (!result.ok) {
              setOperationError(result.error)
              return
            }
            cancel()
            navigation.goBack()
          }}
        />
        {operationError ? (
          <Text {...typography.bodySm} color={colors.error}>
            {operationError}
          </Text>
        ) : null}
        <Button title="Cancelar" variant="ghost" fullWidth onPress={cancel} />
      </MovementPage>
    )
  }
  const hasIncompletePartials = eventHasPartials && !event.paid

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
  const payment = recording ?? (event.paid ? editablePayment(state, paidKey) : undefined)
  const partials = state.paidOccurrencePartials?.[paidKey]
  const last = partials?.at(-1)
  const noun = event.kind === 'expense' ? 'gasto' : 'ingreso'
  const paidSnapshot = event.paid ? state.paidOccurrenceSnapshots?.[paidKey] : undefined
  const paidDate =
    paidSnapshot && !paidSnapshot.paidDateEstimated ? paidSnapshot.paidAtISO : undefined
  if (confirmation) {
    const deleting = confirmation === 'delete'
    const partial = confirmation === 'partial'
    const cancel = () => {
      setConfirmation(undefined)
      setOperationError(undefined)
    }
    const confirm = () => {
      // A second tap must not reverse the previous installment as well.
      if (reversing.current) return
      reversing.current = true
      const result = deleting
        ? removeRecording(paidKey)
        : partial
          ? reverseLastOccurrencePartialPayment(paidKey)
          : toggleOccurrencePaid(paidKey, false)
      if (!result.ok) {
        reversing.current = false
        hapticNotification('error')
        setOperationError(result.error ?? 'No se pudo deshacer el registro.')
        return
      }
      if (deleting) hapticNotification('success')
      else hapticSelection()
      cancel()
      navigation.goBack()
    }
    const lastPocket = last?.cashAffected ? getPocket(state, last.pocketId) : undefined
    const changes = partial
      ? last && lastPocket
        ? [
            {
              pocket: lastPocket,
              ...pocketImpact(lastPocket, event.kind === 'income' ? -last.amount : last.amount),
            },
          ]
        : []
      : paymentChanges(state, paidKey)
    const action = deleting ? 'Eliminar' : partial ? 'Deshacer abono' : 'Volver a pendiente'
    return (
      <MovementPage key="confirmation" title="Confirmar" onBack={cancel} standalone={standalone}>
        <View layout={{ gap: spacing.md }}>
          <Text {...typography.titleLg} color={colors.onSurface}>
            {event.title}
          </Text>
          <Text {...typography.bodyMd} color={colors.onSurface}>
            {deleting
              ? `Se eliminará este ${noun} de ${formatCOP(Math.abs(event.amount))}.`
              : partial && last
                ? `Se deshará solo el abono de ${formatCOP(last.amount)} del ${formatSpanishDate(last.dateISO)}.`
                : last
                  ? `Se desharán todos los abonos de este ${noun}.`
                  : `Este ${noun} de ${formatCOP(Math.abs(event.amount))} volverá a estar pendiente.`}
          </Text>
          {changes.length ? (
            changes.map(({ pocket, before, after, overdrawn }) => (
              <View key={pocket.id}>
                <MovementHeading title={pocket.name} />
                <DetailRow label="Saldo actual" value={formatCOP(before)} tabular icon="wallet" />
                <DetailRow
                  label={overdrawn ? 'Saldo negativo' : 'Nuevo saldo'}
                  value={formatCOP(after)}
                  tabular
                  icon="wallet"
                />
              </View>
            ))
          ) : (
            <Text color={colors.onSurfaceVariant} {...typography.bodyMd}>
              Tu saldo no cambiará.
            </Text>
          )}
          {operationError ? (
            <Text color={colors.error} {...typography.bodySm}>
              {operationError}
            </Text>
          ) : null}
          <Button
            title={action}
            variant="destructive"
            fullWidth
            onPress={confirm}
            disabled={deleting ? !recording : partial ? !last : !event.paid}
          />
          <Button title="Cancelar" variant="ghost" fullWidth onPress={cancel} />
        </View>
      </MovementPage>
    )
  }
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

  const pocket = getPocket(state, event.pocketId)
  const after = movementBalance(event, balances)
  if (pocket && event.source === 'rule' && !event.skipped && !event.paid) {
    const delta = event.remainingAmount ?? event.amount
    const source =
      event.kind === 'expense' ? vehiclePaymentSource(state, paidKey, Math.abs(delta)) : undefined
    const impact = pocketImpact(pocket, delta + (source?.topUp ?? 0))
    detailRows.push(
      {
        label: 'Saldo del bolsillo',
        value: formatCOP(impact.before),
        icon: 'wallet',
        tabular: true,
      },
      {
        label: event.kind === 'income' ? 'Si recibes hoy' : 'Si pagas hoy',
        value: formatCOP(impact.after),
        icon: 'trendUp',
        tabular: true,
      },
    )
  } else if (after !== undefined)
    detailRows.push({
      label: event.paid ? 'Bolsillo al registrar' : 'Total proyectado',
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
          ? overdue
            ? 'Atrasado'
            : 'Pendiente'
          : undefined
  const description = [
    isDeferred ? 'Fecha prevista' : undefined,
    formatSpanishDate(paidDate ?? event.scheduledDateISO),
    isRule ? undefined : getSourceBadgeLabel(event),
    status,
    event.isException ? 'Solo esta vez' : undefined,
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
  }
  const headerActionItems: FloatingHeaderAction[] = []
  if (recording && payment) {
    headerActionItems.push(
      {
        id: 'repeat',
        label: `Repetir ${noun}`,
        icon: 'repeat',
        onPress: () =>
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
          }),
      },
      {
        id: 'pending',
        label: 'Volver a pendiente',
        icon: 'clock',
        onPress: handleTogglePaid,
      },
      {
        id: 'delete',
        label: `Eliminar ${noun}`,
        icon: 'trash',
        destructive: true,
        onPress: () => {
          setOperationError(undefined)
          hapticNotification('warning')
          setConfirmation('delete')
        },
      },
    )
  } else if (payment) {
    headerActionItems.push({
      id: 'pending',
      label: 'Volver a pendiente',
      icon: 'clock',
      onPress: handleTogglePaid,
    })
  }
  if (isRule && event.paid && rule && rule.frequency !== 'once') {
    headerActionItems.push({
      id: 'edit-rule',
      label: 'Editar programación',
      icon: 'calendar',
      onPress: () => rootNavigation.navigate('MovimientoFormSheet', { ruleId: rule.id }),
    })
  }
  if (isRule && !event.paid && !hasIncompletePartials) {
    headerActionItems.push({
      id: 'edit-once',
      label: 'Editar solo esta vez',
      icon: 'edit',
      onPress: handleEditOccurrence,
    })
    if (!event.skipped && !overdue) {
      headerActionItems.push({
        id: 'skip-once',
        label: 'Omitir esta vez',
        icon: 'arrowRight',
        onPress: handleToggleSkipped,
      })
    }
    if (event.isException && (!event.skipped || hasOverrides)) {
      headerActionItems.push({
        id: 'restore',
        label: 'Restaurar original',
        icon: 'repeat',
        onPress: handleRestoreRule,
      })
    }
  }
  return (
    <MovementPage
      title="Movimiento"
      onBack={onBack}
      standalone={standalone}
      headerActions={
        headerActionItems.length > 0
          ? {
              menuAccessibilityLabel: 'Opciones del movimiento',
              items: headerActionItems,
            }
          : undefined
      }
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
          {payment ? (
            <Button
              title={
                recording
                  ? `Editar ${noun}`
                  : event.kind === 'income'
                    ? 'Corregir este ingreso'
                    : 'Corregir este pago'
              }
              fullWidth
              onPress={() =>
                rootNavigation.navigate('MovimientoFormSheet', {
                  ruleId: payment.id,
                  paymentKey: paidKey,
                })
              }
            />
          ) : isRule && event.skipped && !event.paid ? (
            <Button title="Incluir esta vez" fullWidth onPress={handleToggleSkipped} />
          ) : isRule || canCollect ? (
            <Button
              title={
                canCollect
                  ? 'Marcar como cobrado'
                  : event.paid
                    ? 'Volver a pendiente'
                    : overdue
                      ? eventHasPartials
                        ? 'Ya pagué el resto'
                        : 'Ya pagué'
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
              onPress={
                canCollect
                  ? () => handleMarkReceivableCollected(true)
                  : event.paid || !eventHasPartials || overdue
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
      {overdue ? (
        <View layout={{ marginBottom: spacing.lg }}>
          {!eventHasPartials ? (
            <>
              <MovementRow
                title="Lo pagaré después"
                icon="calendar"
                onPress={() => {
                  setOperationError(undefined)
                  setPostponing(true)
                }}
              />
              <MovementRow
                title="No aplica esta vez"
                icon="arrowRight"
                onPress={handleToggleSkipped}
              />
            </>
          ) : null}
          <MovementRow title="Registrar pago parcial" icon="loan" onPress={handleRegisterPartial} />
        </View>
      ) : null}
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
      {isRule && !overdue && !event.paid && !event.skipped && !eventHasPartials ? (
        <MovementRow title="Registrar pago parcial" icon="loan" onPress={handleRegisterPartial} />
      ) : null}
      {canCollect ? (
        <MovementRow
          title="Ya incluido en mi saldo"
          icon="checkCircle"
          onPress={() => handleMarkReceivableCollected(false)}
        />
      ) : null}
      {isRule && last ? (
        <MovementRow
          title="Deshacer último pago parcial"
          icon="repeat"
          onPress={() => {
            setOperationError(undefined)
            hapticNotification('warning')
            setConfirmation('partial')
          }}
        />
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
