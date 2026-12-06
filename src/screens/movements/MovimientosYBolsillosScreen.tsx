import { useNavigation } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  Image,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { icons } from '../../assets/icons'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QuickAddFab,
  RecurrenceSuggestionRow,
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import type { MovementRule } from '../../domain/types'
import type {
  MovementsStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useScreenFocused } from '../../navigation/useScreenFocused'
import {
  useFinancialActions,
  useFinancialState,
  useHorizonDays,
  useProjection,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'

export interface MovimientosYBolsillosScreenProps {
  navigation?: StackNavigationProp<MovementsStackParamList, 'MovimientosHome'>
}

type RuleFilter = 'all' | 'income' | 'expense'

const FILTER_OPTIONS: ReadonlyArray<SegmentedOption<RuleFilter>> = [
  { value: 'all', label: 'Todos' },
  { value: 'income', label: 'Ingresos' },
  { value: 'expense', label: 'Gastos' },
]

const SHORT_MONTHS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const

function formatRuleSchedule(rule: MovementRule): string {
  switch (rule.frequency) {
    case 'once':
      return `Único · ${formatSpanishDate(rule.startDateISO, 'short')}`
    case 'weekly':
      return `Semanal · ${formatSpanishDate(rule.startDateISO, 'short')}`
    case 'biweekly':
      return `Quincenal · ${formatSpanishDate(rule.startDateISO, 'short')}`
    case 'monthly':
      return `Mensual · Día ${rule.dayOfMonth ?? 1}`
    case 'semiannual': {
      const [m1, m2] = rule.semiannualMonths ?? [6, 12]
      const name1 = SHORT_MONTHS[m1 - 1] ?? 'Jun'
      const name2 = SHORT_MONTHS[m2 - 1] ?? 'Dic'
      return `Semestral · ${name1} y ${name2}`
    }
    case 'monthly_buffer':
      return `Colchón mensual · Día ${rule.dayOfMonth ?? 20}`
  }
}

interface RuleRowProps {
  rule: MovementRule
  isLast: boolean
  onEdit: (ruleId: string) => void
}

const RuleRow = memo(function RuleRow({ rule, isLast, onEdit }: RuleRowProps) {
  const { colors, fonts, motion, spacing, typography } = useTheme()
  const rowRef = useRef<ViewRef | null>(null)
  const onEditRef = useRef(onEdit)
  const ruleIdRef = useRef(rule.id)
  onEditRef.current = onEdit
  ruleIdRef.current = rule.id

  const [tapGesture] = useState(() => new TapGestureRecognizer())
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture])

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = rowRef.current
      if (view) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(0.985, 0.985, 1)
          })
          .startAnimation()
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1)
          })
          .startAnimation(motion.stateChange * 0.45)
      }
      onEditRef.current(ruleIdRef.current)
    }
  }, [tapGesture, motion.stateChange])

  useEffect(() => {
    return () => {
      tapGesture.dispose()
    }
  }, [tapGesture])

  const signedAmount = formatCOP(rule.kind === 'income' ? rule.amount : -rule.amount, {
    signed: true,
  })
  const pocketLabel = rule.pocketId === 'remunerated' ? 'Remunerado' : 'Operativa'

  return (
    <View>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          gap: spacing.md,
        }}
      >
        <View
          ref={rowRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled
          layout={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
          }}
        >
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.xs,
                flexWrap: 'wrap',
              }}
            >
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
                numberOfLines={1}
              >
                {rule.title}
              </Text>
            </View>

            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
            >
              {`${formatRuleSchedule(rule)} · ${pocketLabel}`}
            </Text>
          </View>

          <Text
            color={rule.kind === 'income' ? colors.primary : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            numberOfLines={1}
          >
            {signedAmount}
          </Text>
        </View>
      </View>

      {!isLast ? (
        <View
          layout={{ height: 1, marginHorizontal: spacing.lg }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
})

export function MovimientosYBolsillosScreen({
  navigation: propNavigation,
}: MovimientosYBolsillosScreenProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<MovementsStackParamList, 'MovimientosHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const navigation = propNavigation ?? hookNavigation

  const state = useFinancialState()
  const horizonDays = useHorizonDays()
  const projection = useProjection('preference')
  const { confirmPocketTransfer } = useFinancialActions()
  const { pendingCount } = useInbox()
  const { openCount: receiptOpenCount } = useReceipts()
  const screenFocused = useScreenFocused()
  const { suggestions, draftFor, snooze, dismiss } = useRecurrence({ enabled: screenFocused })
  const { colors, fonts, motion, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()

  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all')
  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null)
  const [transferError, setTransferError] = useState('')
  const [recurrenceExpanded, setRecurrenceExpanded] = useState(false)

  const editRule = useCallback(
    (ruleId: string) => rootNavigation.navigate('MovimientoFormSheet', { ruleId }),
    [rootNavigation],
  )

  const pendingTransfers = state.transfers.filter((transfer) => !transfer.completedAtISO)
  const completedTransfers = state.transfers.filter((transfer) => transfer.completedAtISO)

  const remuneratedCardRef = useRef<ViewRef | null>(null)
  const openConfigSheetRef = useRef(() => {
    navigation.navigate('ConfigurarBolsilloSheet')
  })
  openConfigSheetRef.current = () => {
    navigation.navigate('ConfigurarBolsilloSheet')
  }

  const [remuneratedTap] = useState(() => new TapGestureRecognizer())
  const remuneratedTapRecognizers = useMemo(() => [remuneratedTap], [remuneratedTap])

  useEffect(() => {
    remuneratedTap.onTap = () => {
      const view = remuneratedCardRef.current
      if (view) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(0.985, 0.985, 1)
          })
          .startAnimation()
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1)
          })
          .startAnimation(motion.stateChange * 0.45)
      }
      openConfigSheetRef.current()
    }
  }, [remuneratedTap, motion.stateChange])

  useEffect(() => {
    return () => {
      remuneratedTap.dispose()
    }
  }, [remuneratedTap])

  const filteredRules = useMemo(() => {
    if (ruleFilter === 'all') return state.rules
    return state.rules.filter((rule) => rule.kind === ruleFilter)
  }, [state.rules, ruleFilter])

  const ratePercentLabel = Number((state.pockets.remuneratedRateEA * 100).toFixed(2)).toString()

  const totalLiquidity = state.pockets.operatingBalance + state.pockets.remuneratedBalance

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        layout={{ flex: 1 }}
      >
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: getFloatingHeaderContentOffset(insets.top),
            paddingBottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
            gap: spacing.lg,
          }}
        >
          {/* Section 1: Bolsillos */}
          <View layout={{ gap: spacing.md }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.md,
              }}
            >
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.headlineMd.fontSize}
                  lineHeight={typography.headlineMd.lineHeight}
                  fontWeight={typography.headlineMd.fontWeight}
                  numberOfLines={1}
                >
                  Bolsillos
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  font={fonts.tabularRegular}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  numberOfLines={1}
                >
                  {`Liquidez total: ${formatCOP(totalLiquidity)}`}
                </Text>
              </View>

              <Button
                title="Transferir"
                variant="secondary"
                size="sm"
                leftIcon={
                  <Image
                    image={icons.arrow}
                    layout={{ width: 14, height: 14 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                onPress={() => rootNavigation.navigate('TransferirBolsillosSheet')}
              />
            </View>

            <Card variant="surface" padding={0}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: spacing.lg,
                  gap: spacing.md,
                }}
              >
                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                  >
                    Cuenta operativa
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                  >
                    0% E.A. · Gastos del día a día
                  </Text>
                </View>

                <Text
                  color={state.pockets.operatingBalance < 0 ? colors.error : colors.onSurface}
                  font={fonts.tabularBold}
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  numberOfLines={1}
                >
                  {formatCOP(state.pockets.operatingBalance)}
                </Text>
              </View>

              <View
                layout={{ height: 1, marginHorizontal: spacing.lg }}
                style={{ background: colors.outlineVariant }}
              />

              <View
                ref={remuneratedCardRef}
                gestureRecognizers={remuneratedTapRecognizers}
                isUserInteractionEnabled
                layout={{
                  padding: spacing.lg,
                  gap: spacing.sm,
                }}
              >
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.md,
                  }}
                >
                  <View layout={{ flex: 1, gap: spacing.xxs }}>
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                    >
                      Bolsillo remunerado
                    </Text>
                    <Text
                      color={colors.primary}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                    >
                      {`${ratePercentLabel}% E.A. · Rendimiento diario compuesto`}
                    </Text>
                  </View>

                  <Text
                    color={colors.primary}
                    font={fonts.tabularBold}
                    fontSize={typography.titleLg.fontSize}
                    lineHeight={typography.titleLg.lineHeight}
                    numberOfLines={1}
                  >
                    {formatCOP(state.pockets.remuneratedBalance)}
                  </Text>
                </View>

                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.sm,
                  }}
                >
                  <Text
                    color={colors.onSurfaceVariant}
                    font={fonts.tabularRegular}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    layout={{ flex: 1 }}
                    numberOfLines={1}
                  >
                    {`Rendimiento est. (${horizonDays === 90 ? '90 días' : '12 meses'}): +${formatCOP(projection.projectedTotalInterestEarned)}`}
                  </Text>
                  <Badge label="Configurar E.A." tone="primary" size="sm" />
                </View>
              </View>
            </Card>

            {pendingTransfers.length > 0 ? (
              <Card variant="low" padding={spacing.md}>
                <View layout={{ gap: spacing.sm }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.labelMd.fontSize}
                    lineHeight={typography.labelMd.lineHeight}
                    fontWeight={typography.labelMd.fontWeight}
                  >
                    {`Transferencias programadas (${pendingTransfers.length})`}
                  </Text>
                  {pendingTransfers.map((tr) => {
                    const directionLabel =
                      tr.from === 'operating' ? 'Operativa → Remunerado' : 'Remunerado → Operativa'
                    return (
                      <View key={tr.id} layout={{ gap: spacing.xs }}>
                        <View
                          layout={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: spacing.sm,
                          }}
                        >
                          <View layout={{ flex: 1, gap: spacing.xxs }}>
                            <Text
                              color={colors.onSurface}
                              fontSize={typography.bodySm.fontSize}
                              lineHeight={typography.bodySm.lineHeight}
                              fontWeight={typography.bodySm.fontWeight}
                              numberOfLines={1}
                            >
                              {directionLabel}
                            </Text>
                            <Text
                              color={colors.onSurfaceVariant}
                              fontSize={typography.labelSm.fontSize}
                              lineHeight={typography.labelSm.lineHeight}
                              fontWeight={typography.labelSm.fontWeight}
                              numberOfLines={1}
                            >
                              {tr.note
                                ? `${formatSpanishDate(tr.dateISO, 'medium')} · ${tr.note}`
                                : formatSpanishDate(tr.dateISO, 'medium')}
                            </Text>
                          </View>
                          <Text
                            color={colors.primary}
                            font={fonts.tabularBold}
                            fontSize={typography.bodySm.fontSize}
                            lineHeight={typography.bodySm.lineHeight}
                            numberOfLines={1}
                          >
                            {formatCOP(tr.amount)}
                          </Text>
                        </View>
                        <Button
                          title={
                            confirmTransferId === tr.id
                              ? 'Confirmar transferencia ahora'
                              : 'Registrar transferencia'
                          }
                          variant={confirmTransferId === tr.id ? 'primary' : 'secondary'}
                          size="sm"
                          fullWidth
                          onPress={() => {
                            setTransferError('')
                            if (confirmTransferId !== tr.id) {
                              setConfirmTransferId(tr.id)
                              return
                            }
                            const result = confirmPocketTransfer(tr.id)
                            setConfirmTransferId(null)
                            if (!result.ok)
                              setTransferError(
                                result.error ?? 'No se pudo registrar la transferencia.',
                              )
                          }}
                        />
                        {confirmTransferId === tr.id ? (
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.bodySm.fontSize}
                            lineHeight={typography.bodySm.lineHeight}
                            fontWeight={typography.bodySm.fontWeight}
                          >
                            Se moverá el dinero entre los bolsillos con fecha de hoy.
                          </Text>
                        ) : null}
                      </View>
                    )
                  })}
                  {transferError ? (
                    <Text
                      color={colors.error}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                    >
                      {transferError}
                    </Text>
                  ) : null}
                </View>
              </Card>
            ) : null}
            {completedTransfers.length > 0 ? (
              <Card variant="low" padding={spacing.md}>
                <View layout={{ gap: spacing.sm }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.labelMd.fontSize}
                    lineHeight={typography.labelMd.lineHeight}
                    fontWeight={typography.labelMd.fontWeight}
                  >{`Transferencias realizadas (${completedTransfers.length})`}</Text>
                  {completedTransfers.map((tr) => (
                    <Text
                      key={tr.id}
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                    >{`${formatSpanishDate(tr.completedAtISO!, 'medium')} · ${tr.from === 'operating' ? 'Operativa → Remunerado' : 'Remunerado → Operativa'} · ${formatCOP(tr.amount)}`}</Text>
                  ))}
                </View>
              </Card>
            ) : null}

            <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                {receiptOpenCount > 0 ? `Comprobantes (${receiptOpenCount})` : 'Comprobantes'}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {receiptOpenCount === 0
                  ? 'Escanea una tirilla o agrega una captura; la procesamos en segundo plano.'
                  : 'Revisa los comprobantes detectados o agrega nuevas capturas.'}
              </Text>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  title="Escanear"
                  variant="primary"
                  layout={{ flex: 1 }}
                  onPress={() => rootNavigation.navigate('EscanearComprobante')}
                />
                <Button
                  title="Abrir"
                  variant="secondary"
                  layout={{ flex: 1 }}
                  onPress={() => rootNavigation.navigate('Comprobantes')}
                />
              </View>
            </Card>

            <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                Analizar mensaje bancario
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                Pega un mensaje de Bancolombia y lo convertimos en un movimiento.
              </Text>
              <Button
                title="Analizar mensaje"
                variant="secondary"
                fullWidth
                onPress={() => rootNavigation.navigate('AnalizarMensajeSheet')}
              />
            </Card>

            <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                {`Bandeja de detectados (${pendingCount})`}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {pendingCount === 0
                  ? 'Sin mensajes pendientes. Los detectados desde notificaciones aparecerán aquí.'
                  : 'Revisa los movimientos detectados en las notificaciones de tus bancos.'}
              </Text>
              <Button
                title="Abrir bandeja"
                variant="secondary"
                fullWidth
                onPress={() => rootNavigation.navigate('BandejaSheet')}
              />
            </Card>
          </View>

          {/* Section 2: Ingresos y gastos */}
          <View layout={{ gap: spacing.md }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.md,
              }}
            >
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
                numberOfLines={1}
              >
                Ingresos y gastos
              </Text>

              <Button
                title="Nuevo"
                variant="primary"
                size="sm"
                leftIcon={
                  <Image
                    image={icons.plus}
                    layout={{ width: 14, height: 14 }}
                    style={{ tintColor: colors.onPrimary }}
                  />
                }
                onPress={() => rootNavigation.navigate('MovimientoFormSheet', {})}
              />
            </View>

            {state.rules.length > 0 ? (
              <SegmentedControl<RuleFilter>
                options={FILTER_OPTIONS}
                value={ruleFilter}
                onChange={setRuleFilter}
                fullWidth
              />
            ) : null}

            {state.rules.length === 0 ? (
              <EmptyStateCard
                title="Sin movimientos configurados"
                description="Registra tus ingresos quincenales, arriendo, primas semestrales o colchón mensual de gastos variables."
                icon={
                  <Image
                    image={icons.movements}
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Nuevo movimiento',
                  onPress: () => rootNavigation.navigate('MovimientoFormSheet', {}),
                }}
                secondaryAction={{
                  label: 'Cargar datos de ejemplo',
                  onPress: () => rootNavigation.navigate('RespaldoJsonSheet'),
                }}
              />
            ) : filteredRules.length === 0 ? (
              <Card variant="low" padding={spacing.lg}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodyMd.fontSize}
                  lineHeight={typography.bodyMd.lineHeight}
                  fontWeight={typography.bodyMd.fontWeight}
                  textAlign="center"
                >
                  No hay reglas en esta categoría.
                </Text>
              </Card>
            ) : (
              <Card variant="surface" padding={0}>
                {filteredRules.map((rule, index) => (
                  <RuleRow
                    key={rule.id}
                    rule={rule}
                    isLast={index === filteredRules.length - 1}
                    onEdit={editRule}
                  />
                ))}
              </Card>
            )}
            {suggestions.length > 0 ? (
              <View layout={{ gap: spacing.sm }}>
                <Card variant="low" padding={0}>
                  <Button
                    variant="ghost"
                    fullWidth
                    title={`${suggestions.length} ${suggestions.length === 1 ? 'patrón detectado' : 'patrones detectados'}`}
                    accessibilityLabel={
                      suggestions.length === 1
                        ? `1 patrón detectado. ${recurrenceExpanded ? 'Ocultar' : 'Ver'} sugerencias`
                        : `${suggestions.length} patrones detectados. ${recurrenceExpanded ? 'Ocultar' : 'Ver'} sugerencias`
                    }
                    leftIcon={
                      <Image
                        image={icons.sparkle}
                        resizeMode="contain"
                        layout={{ width: 16, height: 16 }}
                        style={{ tintColor: colors.primary }}
                      />
                    }
                    rightIcon={
                      <Image
                        image={icons.arrow}
                        resizeMode="contain"
                        layout={{ width: 14, height: 14 }}
                        style={{
                          tintColor: colors.onSurfaceVariant,
                          rotate: recurrenceExpanded ? -90 : 90,
                        }}
                      />
                    }
                    onPress={() => setRecurrenceExpanded((prev) => !prev)}
                    layout={{
                      justifyContent: 'space-between',
                      paddingHorizontal: spacing.md,
                    }}
                  />
                </Card>

                {recurrenceExpanded ? (
                  <View layout={{ gap: spacing.sm }}>
                    {suggestions.map((pattern) => (
                      <View key={pattern.key} layout={{ gap: spacing.xs }}>
                        <RecurrenceSuggestionRow
                          title={pattern.title}
                          detail={`${formatCOP(pattern.amount)} · ${recurrenceCadenceLabel(pattern.cadence)} · ${pattern.evidence.count} pagos`}
                          actionLabel="Crear"
                          onAction={() =>
                            rootNavigation.navigate('MovimientoFormSheet', {
                              draft: draftFor(pattern),
                              recurrencePatternKey: pattern.key,
                            })
                          }
                          onDismiss={() => snooze(pattern.key)}
                          dismissLabel={`Posponer ${pattern.title} por 7 días`}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          title="No volver a sugerir"
                          accessibilityLabel={`No volver a sugerir ${pattern.title}`}
                          onPress={() => dismiss(pattern.key)}
                          layout={{ alignSelf: 'flex-start' }}
                        />
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </ScrollViewContent>
      </ScrollView>

      <QuickAddFab />

      <FloatingHeader title="Movimientos" subtitle="Bolsillos y reglas" />
    </View>
  )
}
