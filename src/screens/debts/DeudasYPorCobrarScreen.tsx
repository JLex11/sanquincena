import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import {
  Button,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SegmentedControl,
  SheetBackButton,
  useScrollingHeader,
} from '../../components/ui'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { ConnectedSurface } from '../../components/ui/TabSurface'
import { generateDebtSchedule } from '../../domain/amortization'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { groupReceivablesByDebtor } from '../../domain/receivable'
import type {
  DebtsStackParamList,
  PlanStackParamList,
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

export function DeudasYPorCobrarScreen({
  navigation: propNavigation,
}: DeudasYPorCobrarScreenProps) {
  const plan = useNavigation<StackNavigationProp<PlanStackParamList, 'DeudasHome'>>()
  const navigation = propNavigation ?? plan
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const insets = useSafeAreaInsets()
  const header = useScrollingHeader()
  const { colors, spacing, typography } = useTheme()
  const [segment, setSegment] = useState<'debts' | 'receivables'>('debts')
  const [wallet, setWallet] = useState(false)
  const [paid, setPaid] = useState(false)
  const [active, setActive] = useState(0)
  const debts = segment === 'debts'
  const groups = useMemo(
    () => groupReceivablesByDebtor(state.receivables, todayISO),
    [state.receivables, todayISO],
  )
  const unpaid = useMemo(
    () =>
      state.debts
        .filter((d) => d.balance > 0)
        .map((debt) => ({
          debt,
          next: generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, 1)
            .rows[0],
        }))
        .sort((a, b) => (a.next?.dateISO ?? '~').localeCompare(b.next?.dateISO ?? '~')),
    [state.debts, state.anchorDateISO],
  )
  const settled = state.debts.filter((d) => d.balance <= 0)
  const receivables = state.receivables.filter((r) => !r.collected)
  const balance = debts
    ? unpaid.reduce((sum, d) => sum + d.debt.balance, 0)
    : receivables.reduce((sum, r) => sum + Math.max(0, r.amount), 0)
  const create = () =>
    debts ? root.navigate('DeudaFormSheet', {}) : root.navigate('PorCobrarFormSheet', {})
  const open = (debtId: string) =>
    propNavigation
      ? propNavigation.navigate('DeudaDetalle', { debtId })
      : plan.navigate('DeudaDetalle', { debtId })
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.surface }}>
      <ScrollView
        layout={{ flex: 1 }}
        onScroll={header.onScroll}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
      >
        <ScrollViewContent
          layout={{ paddingBottom: getFloatingBottomContentOffset(insets.bottom) }}
        >
          <View
            layout={{
              paddingHorizontal: spacing.lg + spacing.xs,
              paddingTop: getFloatingHeaderContentOffset(insets.top),
              paddingBottom: spacing.lg,
              gap: spacing.md,
            }}
            style={{ background: colors.primaryContainer }}
          >
            <SegmentedControl
              fullWidth
              variant="tonal"
              options={[
                { value: 'debts', label: 'Deudas' },
                { value: 'receivables', label: 'Por cobrar' },
              ]}
              value={segment}
              onChange={setSegment}
            />
            <PlanAmount
              hero
              label={debts ? 'Saldo por pagar' : 'Me deben'}
              value={formatCOP(balance)}
              hint={
                debts
                  ? unpaid.length === 1
                    ? '1 deuda pendiente'
                    : `${unpaid.length} deudas pendientes`
                  : receivables.length === 1
                    ? '1 cuenta pendiente'
                    : `${receivables.length} cuentas pendientes`
              }
            />
          </View>
          <ConnectedSurface backdropColor={colors.primaryContainer}>
            <View layout={{ gap: spacing.sm }}>
              {(debts ? !state.debts.length : !groups.length) ? (
                <EmptyStateCard
                  title={debts ? 'Sin deudas registradas' : 'Sin cuentas por cobrar'}
                  description={
                    debts
                      ? 'Agrega una tarjeta o préstamo para consultar tus próximas cuotas.'
                      : 'Registra préstamos a terceros o cobros pendientes con fecha estimada.'
                  }
                  primaryAction={{
                    label: debts ? 'Agregar deuda' : 'Agregar por cobrar',
                    onPress: create,
                  }}
                />
              ) : (
                <>
                  <View
                    layout={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <Text layout={{ flex: 1 }} {...typography.titleLg} color={colors.onSurface}>
                      {debts ? 'Próximas cuotas' : 'Por cobrar'}
                    </Text>
                    <Button
                      title="+ Nueva"
                      variant="ghost"
                      accessibilityLabel={debts ? 'Nueva deuda' : 'Nueva cuenta por cobrar'}
                      onPress={create}
                    />
                  </View>
                  {debts ? (
                    <>
                      {unpaid.map(({ debt, next }) => {
                        const overdue = !!next && next.dateISO < todayISO
                        const type = debt.kind === 'credit_card' ? 'Tarjeta de crédito' : 'Préstamo'
                        return (
                          <View key={debt.id}>
                            <PlanLine
                              title={debt.name}
                              icon={
                                debt.kind === 'credit_card'
                                  ? 'debts'
                                  : /moto/i.test(debt.name)
                                    ? 'moto'
                                    : 'bank'
                              }
                              subtitle={
                                next
                                  ? (overdue ? 'Vencida · ' : '') +
                                    formatSpanishDate(next.dateISO, 'short') +
                                    ' · ' +
                                    type
                                  : 'Sin cuota activa · Saldo'
                              }
                              value={formatCOP(next?.payment ?? debt.balance)}
                              warning={overdue}
                              onPress={() => open(debt.id)}
                            />
                            <View
                              layout={{ height: 1 }}
                              style={{ background: colors.outlineVariant }}
                            />
                          </View>
                        )
                      })}
                      {unpaid.length ? (
                        <View layout={{ paddingVertical: spacing.md }}>
                          <Button
                            title="Ver plan de pago"
                            leftIcon={
                              <Icon
                                name="calendarCheck"
                                layout={{ width: 20, height: 20 }}
                                style={{ tintColor: colors.onPrimary }}
                              />
                            }
                            fullWidth
                            onPress={() => plan.navigate('DeudaPlanSheet')}
                          />
                        </View>
                      ) : (
                        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                          No tienes cuotas pendientes.
                        </Text>
                      )}
                    </>
                  ) : (
                    groups.map((group) => (
                      <ReceivableGroupCard
                        key={group.key}
                        group={group}
                        todayISO={todayISO}
                        onEdit={(receivableId) =>
                          root.navigate('PorCobrarFormSheet', { receivableId })
                        }
                      />
                    ))
                  )}
                </>
              )}
              {(debts ? unpaid.length : groups.length) > 0 ? (
                <AssistantLink query={debts ? 'debts' : 'receivables'} />
              ) : null}
              {debts ? (
                <View layout={{ paddingTop: spacing.sm }}>
                  <Text {...typography.titleLg} color={colors.onSurface}>
                    Herramientas
                  </Text>
                  <PlanLine
                    title="Simular un crédito"
                    icon="compare"
                    onPress={() => plan.navigate('CreditSimulatorSheet')}
                  />
                  {settled.length ? (
                    <PlanLine
                      title="Deudas pagadas"
                      icon="clock"
                      value={String(settled.length)}
                      expanded={paid}
                      onPress={() => setPaid(!paid)}
                    />
                  ) : null}
                  {paid
                    ? settled.map((debt) => (
                        <PlanLine
                          key={debt.id}
                          title={debt.name}
                          icon="checkCircle"
                          onPress={() => open(debt.id)}
                        />
                      ))
                    : null}
                  {state.debts.length ? (
                    <PlanLine
                      title="Ver tarjetas"
                      icon="debts"
                      onPress={() => setWallet(!wallet)}
                      expanded={wallet}
                    />
                  ) : null}
                  {wallet && state.debts.length ? (
                    <>
                      <DebtCardPager
                        debts={state.debts}
                        activeIndex={Math.min(active, state.debts.length - 1)}
                        onActiveIndexChange={setActive}
                        onOpenDetail={open}
                        anchorISO={state.anchorDateISO}
                      />
                      {state.debts.length > 1 ? (
                        <View
                          layout={{
                            flexDirection: 'row',
                            justifyContent: 'center',
                            flexWrap: 'wrap',
                          }}
                        >
                          {state.debts.map((debt, i) => (
                            <Button
                              key={debt.id}
                              title={String(i + 1)}
                              variant={active === i ? 'tonal' : 'ghost'}
                              accessibilityLabel={debt.name}
                              onPress={() => setActive(i)}
                            />
                          ))}
                        </View>
                      ) : null}
                    </>
                  ) : null}
                </View>
              ) : null}
            </View>
          </ConnectedSurface>
        </ScrollViewContent>
      </ScrollView>
      <FloatingHeader
        title="Deudas y por cobrar"
        scroll={header}
        showSidebarButton={false}
        leftContent={<SheetBackButton label="Volver" onPress={() => navigation.goBack()} />}
      />
    </View>
  )
}
