import { useNavigation } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  createListDataSource,
  Image,
  List,
  type ListItem,
  type ListRenderers,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
import { buildBudgetOverview } from '../../domain/budgets'
import { formatCOP } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { pocketName, totalPocketBalance } from '../../domain/pockets'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import type { MovementRule, PocketId } from '../../domain/types'
import type {
  MovementsStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useScreenFocused } from '../../navigation/useScreenFocused'
import {
  useBudgets,
  useExperience,
  useFinancialActions,
  useFinancialState,
  useTodayISO,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import { PayrollSummaryCard } from '../payroll'
import { CaptureSection } from './CaptureSection'
import { PendingTransfersCard } from './PendingTransfersCard'
import { PocketCarousel } from './PocketCarousel'

export interface MovimientosYBolsillosScreenProps {
  navigation?: StackNavigationProp<MovementsStackParamList, 'MovimientosHome'>
}

type RuleFilter = 'all' | 'income' | 'expense'

const FILTER_OPTIONS: ReadonlyArray<SegmentedOption<RuleFilter>> = [
  { value: 'all', label: 'Todos' },
  { value: 'income', label: 'Ingresos' },
  { value: 'expense', label: 'Gastos' },
]

interface RuleRowProps {
  rule: MovementRule
  pocketLabel: string
  isLast: boolean
  onEdit: (ruleId: string) => void
}

const RuleRow = memo(function RuleRow({ rule, pocketLabel, isLast, onEdit }: RuleRowProps) {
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
              {`${describeRuleSchedule(rule)} · ${pocketLabel}`}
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

type MovementSection = 'bolsillos' | 'rules' | 'control' | 'capture'

type MovementListTypes = {
  section: { key: MovementSection }
}

const MOVEMENT_SECTION_ITEMS: readonly ListItem<MovementListTypes>[] = [
  { type: 'section', key: 'bolsillos', data: { key: 'bolsillos' } },
  { type: 'section', key: 'rules', data: { key: 'rules' } },
  { type: 'section', key: 'control', data: { key: 'control' } },
  { type: 'section', key: 'capture', data: { key: 'capture' } },
]

export function MovimientosYBolsillosScreen({
  navigation: propNavigation,
}: MovimientosYBolsillosScreenProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<MovementsStackParamList, 'MovimientosHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const navigation = propNavigation ?? hookNavigation

  const state = useFinancialState()
  const experience = useExperience()
  const budgets = useBudgets()
  const todayISO = useTodayISO()
  const { confirmPocketTransfer } = useFinancialActions()
  const { pendingCount } = useInbox()
  const { openCount: receiptOpenCount } = useReceipts()
  const screenFocused = useScreenFocused()
  const { patterns, suggestions, draftFor, snooze, dismiss } = useRecurrence({
    enabled: screenFocused,
  })
  const { colors, fonts, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()

  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all')
  const [recurrenceExpanded, setRecurrenceExpanded] = useState(false)

  const [dataSource] = useState(() => createListDataSource<MovementListTypes>())
  useLayoutEffect(() => {
    dataSource.replaceData(MOVEMENT_SECTION_ITEMS, false)
  }, [dataSource])
  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const editRule = useCallback(
    (ruleId: string) => rootNavigation.navigate('MovimientoFormSheet', { ruleId }),
    [rootNavigation],
  )
  const createPocket = useCallback(
    () => navigation.navigate('ConfigurarBolsilloSheet', undefined),
    [navigation],
  )
  const openPocketEditor = useCallback(
    (pocketId: PocketId) => navigation.navigate('ConfigurarBolsilloSheet', { pocketId }),
    [navigation],
  )
  const openComprobantes = useCallback(
    () => rootNavigation.navigate('Comprobantes'),
    [rootNavigation],
  )
  const openAnalizarMensaje = useCallback(
    () => rootNavigation.navigate('AnalizarMensajeSheet'),
    [rootNavigation],
  )
  const openBandeja = useCallback(() => rootNavigation.navigate('BandejaSheet'), [rootNavigation])

  const pendingTransfers = state.transfers.filter((transfer) => !transfer.completedAtISO)

  const filteredRules = useMemo(() => {
    if (ruleFilter === 'all') return state.rules
    return state.rules.filter((rule) => rule.kind === ruleFilter)
  }, [state.rules, ruleFilter])

  const totalLiquidity = totalPocketBalance(state)
  const budgetOverview = useMemo(
    () => buildBudgetOverview(state, budgets, todayISO),
    [state, budgets, todayISO],
  )
  const subscriptions = useMemo(
    () =>
      patterns.filter(
        (pattern) =>
          pattern.kind === 'expense' &&
          (pattern.cadence === 'monthly' || pattern.cadence === 'semiannual'),
      ),
    [patterns],
  )
  const monthlySubscriptions = subscriptions.reduce(
    (sum, pattern) => sum + (pattern.cadence === 'monthly' ? pattern.amount : pattern.amount / 6),
    0,
  )
  const pocketNameFor = useCallback((id: PocketId) => pocketName(state, id), [state])

  const renderers: ListRenderers<MovementListTypes> = {
    section: ({ item }) => {
      switch (item.data.key) {
        case 'bolsillos':
          return (
            <View layout={{ gap: spacing.md, paddingBottom: spacing.lg }}>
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
                    {`Liquidez total: ${formatCOP(totalLiquidity, { compact: true })}`}
                  </Text>
                </View>

                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <Button
                    title="Nuevo"
                    variant="secondary"
                    size="sm"
                    leftIcon={
                      <Image
                        image={icons.plus}
                        layout={{ width: 14, height: 14 }}
                        style={{ tintColor: colors.onSurface }}
                      />
                    }
                    onPress={createPocket}
                  />
                  <Button
                    title="Transferir"
                    variant="primary"
                    size="sm"
                    leftIcon={
                      <Image
                        image={icons.arrow}
                        layout={{ width: 14, height: 14 }}
                        style={{ tintColor: colors.onPrimary }}
                      />
                    }
                    onPress={() => rootNavigation.navigate('TransferirBolsillosSheet')}
                  />
                </View>
              </View>

              <PocketCarousel
                pockets={state.pockets}
                onSelect={openPocketEditor}
                onCreate={createPocket}
                showRate={experience === 'advanced'}
              />

              <PendingTransfersCard
                transfers={pendingTransfers}
                onConfirm={confirmPocketTransfer}
                pocketNameFor={pocketNameFor}
              />
            </View>
          )

        case 'rules':
          return (
            <View layout={{ gap: spacing.md, paddingBottom: spacing.lg }}>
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

              <PayrollSummaryCard compact />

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
                      pocketLabel={pocketName(state, rule.pocketId)}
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
          )

        case 'control':
          return (
            <View layout={{ gap: spacing.md, paddingBottom: spacing.lg }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
                numberOfLines={1}
              >
                Control
              </Text>
              <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                      numberOfLines={1}
                    >
                      Sobres
                    </Text>
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      numberOfLines={2}
                    >
                      {budgets.length === 0
                        ? 'Configura cuánto puedes gastar por categoría.'
                        : `${formatCOP(budgetOverview.totalRemaining)} disponibles de ${formatCOP(budgetOverview.totalLimit)}`}
                    </Text>
                  </View>
                  {budgets.length > 0 ? (
                    <Badge
                      label={`${budgetOverview.overCount} excedido${budgetOverview.overCount === 1 ? '' : 's'}`}
                      tone={budgetOverview.overCount > 0 ? 'error' : 'primary'}
                      size="sm"
                    />
                  ) : null}
                </View>

                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />

                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                    numberOfLines={1}
                  >
                    Suscripciones
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    numberOfLines={2}
                  >
                    {subscriptions.length === 0
                      ? 'Aún no detectamos cobros recurrentes.'
                      : `${subscriptions.length} detectada${subscriptions.length === 1 ? '' : 's'} · ${formatCOP(monthlySubscriptions)}/mes`}
                  </Text>
                </View>

                <Button
                  title="Configurar sobres y suscripciones"
                  variant="secondary"
                  size="sm"
                  onPress={() => navigation.navigate('ControlSheet')}
                />
              </Card>
            </View>
          )

        case 'capture':
          return (
            <CaptureSection
              receiptOpenCount={receiptOpenCount}
              inboxPendingCount={pendingCount}
              onOpenComprobantes={openComprobantes}
              onOpenAnalizarMensaje={openAnalizarMensaje}
              onOpenBandeja={openBandeja}
            />
          )

        default:
          return null
      }
    },
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <List
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={420}
        showsVerticalScrollIndicator={false}
        contentPadding={{
          top: getFloatingHeaderContentOffset(insets.top),
          bottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
          left: spacing.pageMargin,
          right: spacing.pageMargin,
        }}
        layout={{ flex: 1 }}
      />

      <QuickAddFab />

      <FloatingHeader title="Plata" subtitle="Cuentas, reglas y captura" />
    </View>
  )
}
