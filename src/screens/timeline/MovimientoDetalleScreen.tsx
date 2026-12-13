import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  getFloatingBottomContentOffset,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { frequencyLabel } from '../../domain/frequency'
import { OPERATING_POCKET_ID, pocketDisplayLabelById, pocketName } from '../../domain/pockets'
import type { OccurrenceException, TimelineEvent } from '../../domain/types'
import { hapticImpact } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
  TimelineStackParamList,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  useProjection,
} from '../../state/financialSelectors'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'

export interface MovimientoDetalleScreenProps {
  navigation?: StackNavigationProp<TimelineStackParamList, 'MovimientoDetalle'>
  route?: ScreenRouteProp<TimelineStackParamList, 'MovimientoDetalle'>
}

function getKindBadge(event: TimelineEvent): {
  label: string
  tone: 'primary' | 'warning' | 'neutral'
} {
  if (event.kind === 'income') {
    return { label: 'Ingreso', tone: 'primary' }
  }
  if (event.kind === 'transfer') {
    return { label: 'Transferencia', tone: 'neutral' }
  }
  return { label: 'Gasto', tone: 'neutral' }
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

interface DetailRowProps {
  label: string
  value: string
  tabular?: boolean
  isLast?: boolean
}

function DetailRow({ label, value, tabular = false, isLast = false }: DetailRowProps) {
  const { colors, spacing, typography, fonts } = useTheme()

  return (
    <View>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: spacing.md,
          gap: spacing.md,
        }}
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight={typography.bodyMd.fontWeight}
        >
          {label}
        </Text>
        {tabular ? (
          <Text
            color={colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            textAlign="end"
            layout={{ flexShrink: 1 }}
          >
            {value}
          </Text>
        ) : (
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            textAlign="end"
            layout={{ flexShrink: 1 }}
          >
            {value}
          </Text>
        )}
      </View>
      {!isLast ? (
        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      ) : null}
    </View>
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
  const insets = useSafeAreaInsets()
  const { colors, radii, spacing, typography, fonts } = useTheme()
  const [operationError, setOperationError] = useState<string | undefined>()
  const state = useFinancialState()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const fullYearProjection = useProjection('year')
  const projection = useProjection()
  const {
    toggleOccurrencePaid,
    setOccurrenceException,
    removeOccurrenceException,
    markReceivableCollected,
    reverseLastOccurrencePartialPayment,
  } = useFinancialActions()

  const event =
    fullYearProjection.timelineEvents.find((e) => e.key === occurrenceKey) ??
    projection.timelineEvents.find((e) => e.key === occurrenceKey)

  const rule = event?.ruleId ? state.rules.find((r) => r.id === event.ruleId) : undefined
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
      state.goals?.some((goal) => goal.status === 'active' && goal.vehicleRuleId === event.ruleId)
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

  if (!event) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        layout={{ flex: 1 }}
        style={{ background: colors.background }}
      >
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.xl,
            paddingBottom: insets.bottom + spacing.xl,
          }}
        >
          <EmptyStateCard
            title="Movimiento no encontrado"
            description="Este movimiento ya no aparece en tu proyección."
            primaryAction={{
              label: 'Volver',
              onPress: () => navigation.goBack(),
            }}
          />
        </ScrollViewContent>
      </ScrollView>
    )
  }

  const eventHasPartials = hasPartialFields(event)
  const hasIncompletePartials = eventHasPartials && !event.paid
  const hasReceivedPartial = Math.abs(event.paidAmount ?? 0) > 0

  const kindBadge = getKindBadge(event)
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

  const isDeferred = event.scheduledDateISO !== event.dateISO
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

  const detailRows: DetailRowProps[] = [
    {
      label: event.historicalDetailsUnknown ? 'Categoría actual' : 'Categoría',
      value: event.category,
    },
    { label: 'Bolsillo', value: pocketValue },
  ]

  if (rule) {
    detailRows.push({
      label: event.paid ? 'Frecuencia actual' : 'Frecuencia',
      value: frequencyLabel(rule.frequency),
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
        label: 'Recibido',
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

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      layout={{ flex: 1 }}
      style={{ background: colors.background }}
    >
      <ScrollViewContent
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.lg,
          paddingBottom: getFloatingBottomContentOffset(insets.bottom),
          gap: spacing.lg,
        }}
      >
        <SharedElement id={`event-${occurrenceKey}`}>
          <View
            layout={{
              padding: spacing.lg,
              gap: spacing.md,
              ...hairlineBorderLayout(1),
            }}
            style={{
              background: event.paid || event.skipped ? colors.surfaceContainerLow : colors.surface,
              cornerRadius: radii.lg,
              ...hairlineBorderStyle(colors),
            }}
          >
            <View
              layout={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: spacing.xs,
              }}
            >
              <Badge label={kindBadge.label} tone={kindBadge.tone} />
              <Badge label={getSourceBadgeLabel(event)} tone="neutral" />
              {event.skipped ? (
                <Badge
                  label={event.paid ? 'Omitido · Pagado' : 'Omitido'}
                  tone={event.paid ? 'warning' : 'neutral'}
                />
              ) : event.paid ? (
                <Badge label="Pagado" tone="primary" />
              ) : hasIncompletePartials ? (
                <Badge label="Pago parcial" tone="warning" />
              ) : event.source === 'rule' ? (
                <Badge label="Pendiente" tone="neutral" />
              ) : null}
              {event.isException ? <Badge label="Excepción" tone="warning" /> : null}
            </View>

            <View layout={{ gap: spacing.xs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
              >
                {event.title}
              </Text>
              <Text
                color={amountColor}
                font={event.historicalAmountUnknown ? undefined : fonts.tabularBold}
                fontSize={
                  event.historicalAmountUnknown
                    ? typography.titleMd.fontSize
                    : typography.displayLgMobile.fontSize
                }
                lineHeight={
                  event.historicalAmountUnknown
                    ? typography.titleMd.lineHeight
                    : typography.displayLgMobile.lineHeight
                }
              >
                {formattedAmount}
              </Text>
            </View>

            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.md,
              }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight={typography.bodyMd.fontWeight}
              >
                {`${isDeferred ? 'Fecha prevista: ' : ''}${formatSpanishDate(event.scheduledDateISO, 'medium')}`}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                font={fonts.tabularRegular}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
              >
                {`Saldo ${formatCOP(event.balanceAfter)}`}
              </Text>
            </View>
          </View>
        </SharedElement>

        <Card variant="surface" padding={spacing.lg}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            layout={{ marginBottom: spacing.xs }}
          >
            Desglose del movimiento
          </Text>
          {detailRows.map((row, idx) => (
            <DetailRow
              key={row.label}
              label={row.label}
              value={row.value}
              tabular={row.tabular}
              isLast={idx === detailRows.length - 1}
            />
          ))}
        </Card>

        {event.source === 'rule' && event.ruleId ? (
          <Card variant="surface" padding={spacing.lg}>
            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
                layout={{ marginBottom: spacing.xs }}
              >
                Este movimiento
              </Text>
              {operationError ? (
                <Text
                  color={colors.error}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {operationError}
                </Text>
              ) : null}
              {event.historicalDetailsUnknown ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  Este pago antiguo no conserva todos sus detalles; la descripción y categoría
                  pueden corresponder a la programación actual.
                </Text>
              ) : null}
              {hasIncompletePartials ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  Para editar u omitir este movimiento, deshaz primero los pagos parciales.
                </Text>
              ) : !event.paid ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  Marcar como pagado aplica el movimiento al bolsillo hoy. Si ya está reflejado en
                  el saldo conciliado, elige «Ya incluido en mi saldo».
                </Text>
              ) : (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {eventHasPartials
                    ? 'Marcar como pendiente deshace todos los pagos de este movimiento.'
                    : 'Para editar u omitir el movimiento, márcalo como pendiente.'}
                </Text>
              )}

              <Button
                title={
                  event.paid
                    ? 'Marcar como pendiente'
                    : eventHasPartials
                      ? 'Registrar pago parcial'
                      : 'Marcar como pagado'
                }
                variant="primary"
                fullWidth
                disabled={event.skipped && !event.paid}
                onPress={event.paid || !eventHasPartials ? handleTogglePaid : handleRegisterPartial}
              />
              {!event.paid && !event.skipped && !eventHasPartials ? (
                <Button
                  title="Ya incluido en mi saldo"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    hapticImpact('medium')
                    toggleOccurrencePaid(`${event.ruleId}:${event.originalDateISO}`, true, false)
                  }}
                />
              ) : null}

              {!event.paid && !event.skipped && !eventHasPartials ? (
                <Button
                  title="Registrar pago parcial"
                  variant="secondary"
                  fullWidth
                  onPress={handleRegisterPartial}
                />
              ) : null}

              {hasReceivedPartial ? (
                <Button
                  title="Deshacer último pago parcial"
                  variant="subtle"
                  fullWidth
                  onPress={handleReverseLastPartial}
                />
              ) : null}

              <Button
                title="Editar solo esta vez"
                variant="secondary"
                fullWidth
                disabled={event.paid || hasIncompletePartials}
                onPress={handleEditOccurrence}
              />

              <Button
                title={event.skipped ? 'Incluir esta vez' : 'Omitir esta vez'}
                variant="subtle"
                fullWidth
                disabled={event.paid || hasIncompletePartials}
                onPress={handleToggleSkipped}
              />

              {event.isException ? (
                <Button
                  title="Restaurar original"
                  variant="ghost"
                  fullWidth
                  disabled={event.paid || hasIncompletePartials}
                  onPress={handleRestoreRule}
                />
              ) : null}
            </View>
          </Card>
        ) : null}

        {event.source === 'receivable' && receivable && !receivable.collected ? (
          <Card variant="surface" padding={spacing.lg}>
            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight={typography.bodyMd.fontWeight}
              >
                {`Al marcar este préstamo como cobrado, se sumará a tu saldo en ${pocketName(state, OPERATING_POCKET_ID)} hoy. Si ya está reflejado en el saldo conciliado, elige «Ya incluido en mi saldo».`}
              </Text>
              <Button
                title="Marcar como cobrado"
                variant="primary"
                fullWidth
                onPress={() => handleMarkReceivableCollected(true)}
              />
              <Button
                title="Ya incluido en mi saldo"
                variant="secondary"
                fullWidth
                onPress={() => handleMarkReceivableCollected(false)}
              />
            </View>
          </Card>
        ) : null}

        {event.source === 'yield' ? (
          <Card variant="low" padding={spacing.lg}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
              fontWeight={typography.bodyMd.fontWeight}
            >
              {`Rendimiento diario estimado de «${fromPocketName}», calculado con la tasa E.A. y capitalización compuesta. El valor real depende de las condiciones de tu entidad financiera.`}
            </Text>
          </Card>
        ) : null}

        {event.source === 'debt' ? (
          <Card variant="low" padding={spacing.lg}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
              fontWeight={typography.bodyMd.fontWeight}
            >
              Esta cuota proviene del plan de amortización de tu deuda. El reparto entre capital e
              intereses se calcula con la tasa E.A. y las cuotas se detienen automáticamente al
              llegar a $0.
            </Text>
          </Card>
        ) : null}

        {event.source === 'transfer' ? (
          <Card variant="low" padding={spacing.lg}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
              fontWeight={typography.bodyMd.fontWeight}
            >
              {`Transferencia interna entre «${transferFromPocketLabel}» y «${transferToPocketLabel ?? 'otro bolsillo'}». Mueve liquidez entre bolsillos sin alterar tu saldo neto total.`}
            </Text>
          </Card>
        ) : null}
      </ScrollViewContent>
    </ScrollView>
  )
}
