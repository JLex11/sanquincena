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
  Badge,
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QuickAddFab,
  SegmentedControl,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { Receivable } from '../../domain/types'
import type {
  DebtsStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { DebtCardPager } from './DebtCardPager'

export interface DeudasYPorCobrarScreenProps {
  navigation?: StackNavigationProp<DebtsStackParamList, 'DeudasHome'>
  route?: ScreenRouteProp<DebtsStackParamList, 'DeudasHome'>
}

type SegmentTab = 'debts' | 'receivables'

type ReceivableListSection = 'receivablesEmpty' | 'receivables' | 'addReceivable'

type ReceivableListTypes = {
  section: { key: ReceivableListSection }
}

function safeFormatSpanishDate(dateISO: string): string {
  try {
    return formatSpanishDate(dateISO, 'medium')
  } catch {
    return dateISO
  }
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

interface ReceivableRowItemProps {
  receivable: Receivable
  todayISO: string
  onEdit: (receivableId: string) => void
}

const ReceivableRowItem = memo(function ReceivableRowItem({
  receivable,
  todayISO,
  onEdit,
}: ReceivableRowItemProps) {
  const { colors, spacing, typography, fonts } = useTheme()
  const onEditRef = useRef(onEdit)
  const recIdRef = useRef(receivable.id)
  onEditRef.current = onEdit
  recIdRef.current = receivable.id

  const [tapGesture] = useState(() => new TapGestureRecognizer())
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture])

  useEffect(() => {
    tapGesture.onTap = () => {
      onEditRef.current(recIdRef.current)
    }
  }, [tapGesture])

  useEffect(() => {
    return () => {
      tapGesture.dispose()
    }
  }, [tapGesture])

  const isOverdue = !receivable.collected && receivable.expectedDateISO < todayISO

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        gap: spacing.md,
      }}
      style={{
        opacity: receivable.collected ? 0.65 : 1,
      }}
    >
      <View
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{ flex: 1, gap: spacing.xxs }}
      >
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: spacing.xs,
          }}
        >
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {receivable.debtor}
          </Text>
          {receivable.collected ? (
            <Badge label="Cobrado" tone="primary" />
          ) : isOverdue ? (
            <Badge label="Vencida" tone="error" />
          ) : null}
        </View>

        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {receivable.title}
        </Text>

        <Text
          color={isOverdue ? colors.error : colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
        >
          {`Recaudo estimado: ${safeFormatSpanishDate(receivable.expectedDateISO)}`}
        </Text>
      </View>

      <View
        layout={{
          alignItems: 'flex-end',
          gap: spacing.xs,
        }}
      >
        <Text
          color={receivable.collected ? colors.onSurfaceVariant : colors.primary}
          font={fonts.tabularBold}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(receivable.amount)}
        </Text>
      </View>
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

  const selectDebtIndex = useCallback((index: number) => {
    setActiveDebtIndex(index)
  }, [])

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
            <View layout={{ paddingBottom: spacing.lg }}>
              <Card variant="surface" padding={0}>
                {state.receivables.map((receivable, index) => (
                  <View key={receivable.id}>
                    {index > 0 ? (
                      <View
                        layout={{ height: 1, marginHorizontal: spacing.lg }}
                        style={{ background: colors.outlineVariant }}
                      />
                    ) : null}
                    <ReceivableRowItem
                      receivable={receivable}
                      todayISO={todayISO}
                      onEdit={editReceivable}
                    />
                  </View>
                ))}
              </Card>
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
