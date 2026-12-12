import { useNavigation } from 'nitro-ui-navigation'
import {
  createListDataSource,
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
import { Icon } from '../../assets/icons'
import {
  Button,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QuickAddFab,
  SegmentedControl,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { groupReceivablesByDebtor } from '../../domain/receivable'
import { hapticSelection } from '../../native/haptics'
import type {
  DebtsStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { DebtCardPager } from './DebtCardPager'
import { ReceivableGroupCard } from './ReceivableGroupCard'

export interface DeudasYPorCobrarScreenProps {
  navigation?: StackNavigationProp<DebtsStackParamList, 'DeudasHome'>
  route?: ScreenRouteProp<DebtsStackParamList, 'DeudasHome'>
}

type SegmentTab = 'debts' | 'receivables'

type ReceivableListSection = 'receivablesEmpty' | 'receivables' | 'addReceivable'

type ReceivableListTypes = {
  section: { key: ReceivableListSection }
}

interface DebtDotProps {
  index: number
  debtName: string
  active: boolean
  onSelect: (index: number) => void
}

const DebtDot = memo(function DebtDot({ index, debtName, active, onSelect }: DebtDotProps) {
  const { colors, radii, spacing } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)
  const onSelectRef = useRef(onSelect)
  const indexRef = useRef(index)
  onSelectRef.current = onSelect
  indexRef.current = index
  const [tap] = useState(() => new TapGestureRecognizer())

  useEffect(() => {
    tap.onTap = () => onSelectRef.current(indexRef.current)
    return () => {
      try {
        tap.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [tap])

  useAccessibility(viewRef, `${debtName}, tarjeta ${index + 1}`, 'button', true, active, () =>
    onSelectRef.current(indexRef.current),
  )

  const gestureRecognizers = useMemo(() => [tap], [tap])
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        height: spacing.xl,
        justifyContent: 'center',
        paddingHorizontal: spacing.xxs,
      }}
    >
      <View
        layout={{ width: active ? spacing.lg + 8 : spacing.sm, height: spacing.sm }}
        style={{
          background: active ? colors.primary : colors.outlineVariant,
          cornerRadius: radii.full,
        }}
      />
    </View>
  )
})

export function DeudasYPorCobrarScreen({
  navigation: propNavigation,
}: DeudasYPorCobrarScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<DebtsStackParamList, 'DeudasHome'>>()
  const navigation = propNavigation ?? hookNavigation
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { colors, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const [segment, setSegment] = useState<SegmentTab>('debts')
  const [activeDebtIndex, setActiveDebtIndex] = useState(0)

  const openDebtDetail = useCallback(
    (debtId: string) => navigation.navigate('DeudaDetalle', { debtId }),
    [navigation],
  )
  const editReceivable = useCallback(
    (receivableId: string) => rootNavigation.navigate('PorCobrarFormSheet', { receivableId }),
    [rootNavigation],
  )

  const totalDebtBalance = useMemo(
    () => state.debts.reduce((acc, debt) => acc + Math.max(0, debt.balance), 0),
    [state.debts],
  )

  const totalPendingReceivables = useMemo(
    () =>
      state.receivables.reduce(
        (acc, rec) => acc + (rec.collected ? 0 : Math.max(0, rec.amount)),
        0,
      ),
    [state.receivables],
  )

  const receivableGroups = useMemo(
    () => groupReceivablesByDebtor(state.receivables, todayISO),
    [state.receivables, todayISO],
  )

  const segmentOptions = useMemo(
    () => [
      {
        value: 'debts' as const,
        label: `Deudas (${formatCOP(totalDebtBalance, { compact: true })})`,
      },
      {
        value: 'receivables' as const,
        label: `Me deben (${formatCOP(totalPendingReceivables, { compact: true })})`,
      },
    ],
    [totalDebtBalance, totalPendingReceivables],
  )

  const safeActiveDebtIndex =
    state.debts.length > 0 ? Math.min(activeDebtIndex, state.debts.length - 1) : 0

  const selectDebtIndex = useCallback(
    (index: number) => {
      if (index === activeDebtIndex) return
      hapticSelection()
      setActiveDebtIndex(index)
    },
    [activeDebtIndex],
  )

  const listItems = useMemo<ListItem<ReceivableListTypes>[]>(() => {
    if (state.receivables.length === 0) {
      return [{ type: 'section', key: 'receivablesEmpty', data: { key: 'receivablesEmpty' } }]
    }
    return [
      { type: 'section', key: 'receivables', data: { key: 'receivables' } },
      { type: 'section', key: 'addReceivable', data: { key: 'addReceivable' } },
    ]
  }, [state.receivables])

  const [dataSource] = useState(() =>
    createListDataSource<ReceivableListTypes>({
      isContentEqualByType: {
        section: () => false,
      },
    }),
  )
  useLayoutEffect(() => {
    dataSource.replaceData(listItems, false)
  }, [dataSource, listItems])
  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const renderers: ListRenderers<ReceivableListTypes> = {
    section: ({ item }) => {
      switch (item.data.key) {
        case 'receivablesEmpty':
          return (
            <EmptyStateCard
              title="Sin cuentas por cobrar"
              description="Registra préstamos a terceros o cobros pendientes con fecha estimada."
              icon={
                <Icon
                  name="plus"
                  layout={{ width: 22, height: 22 }}
                  style={{ tintColor: colors.primary }}
                />
              }
              primaryAction={{
                label: 'Agregar por cobrar',
                onPress: () => rootNavigation.navigate('PorCobrarFormSheet', {}),
              }}
            />
          )

        case 'receivables':
          return (
            <View layout={{ gap: spacing.sm, paddingBottom: spacing.lg }}>
              {receivableGroups.map((group) => (
                <ReceivableGroupCard
                  key={group.key}
                  group={group}
                  todayISO={todayISO}
                  onEdit={editReceivable}
                />
              ))}
            </View>
          )

        case 'addReceivable':
          return (
            <Button
              title="Agregar cuenta por cobrar"
              variant="secondary"
              fullWidth
              onPress={() => rootNavigation.navigate('PorCobrarFormSheet', {})}
            />
          )

        default:
          return null
      }
    },
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <View
        layout={{
          paddingTop: getFloatingHeaderContentOffset(insets.top),
          paddingHorizontal: spacing.pageMargin,
          paddingBottom: spacing.sm,
        }}
      >
        <SegmentedControl
          fullWidth
          options={segmentOptions}
          value={segment}
          onChange={setSegment}
        />
      </View>

      {segment === 'debts' ? (
        <View layout={{ flex: 1 }}>
          {state.debts.length === 0 ? (
            <View layout={{ paddingTop: spacing.lg, paddingHorizontal: spacing.pageMargin }}>
              <EmptyStateCard
                title="Sin deudas registradas"
                description="Agrega tus tarjetas de crédito o préstamos para calcular capital vs. intereses E.A., detener cuotas al llegar a $0 y simular abonos extra."
                icon={
                  <Icon
                    name="debts"
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Agregar deuda',
                  onPress: () => rootNavigation.navigate('DeudaFormSheet', {}),
                }}
              />
            </View>
          ) : (
            <>
              <DebtCardPager
                debts={state.debts}
                activeIndex={safeActiveDebtIndex}
                onActiveIndexChange={setActiveDebtIndex}
                onOpenDetail={openDebtDetail}
                anchorISO={state.anchorDateISO}
              />
              {/* Flexible spacer: indicator, hint and add button anchor to
                  the bottom, leaving the area under the cards open. */}
              <View layout={{ flex: 1 }} />
              {state.debts.length > 1 ? (
                <View
                  layout={{
                    flexDirection: 'row',
                    justifyContent: 'center',
                    paddingTop: spacing.sm,
                  }}
                >
                  {state.debts.map((debt, index) => (
                    <DebtDot
                      key={debt.id}
                      index={index}
                      debtName={debt.name}
                      active={index === safeActiveDebtIndex}
                      onSelect={selectDebtIndex}
                    />
                  ))}
                </View>
              ) : null}
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
                textAlign="center"
                layout={{ paddingTop: spacing.xs }}
              >
                {state.debts.length > 1
                  ? 'Desliza entre tarjetas y toca para ver el detalle.'
                  : 'Toca la tarjeta para ver su detalle.'}
              </Text>
              <View
                layout={{
                  paddingHorizontal: spacing.pageMargin,
                  paddingTop: spacing.lg,
                  paddingBottom:
                    getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
                }}
              >
                <Button
                  title="Agregar otra deuda"
                  variant="secondary"
                  fullWidth
                  onPress={() => rootNavigation.navigate('DeudaFormSheet', {})}
                />
              </View>
            </>
          )}
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={280}
          showsVerticalScrollIndicator={false}
          contentPadding={{
            top: spacing.lg,
            bottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
            left: spacing.pageMargin,
            right: spacing.pageMargin,
          }}
          layout={{ flex: 1 }}
        />
      )}

      <QuickAddFab />

      <FloatingHeader title="Deudas y por cobrar" />
    </View>
  )
}
