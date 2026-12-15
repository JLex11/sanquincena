import { useNavigation } from 'nitro-ui-navigation'
import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useState } from 'react'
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
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { ConnectedSurface } from '../../components/ui/TabSurface'
import { generateDebtSchedule } from '../../domain/amortization'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { groupReceivablesByDebtor, receivableRemainingAmount } from '../../domain/receivable'
import type {
  DebtsStackParamList,
  PlanStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useExperience, useFinancialState, useTodayISO } from '../../state/financialSelectors'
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
  const layout = useAdaptiveLayout()
  const header = useScrollingHeader()
  const { colors, spacing, typography } = useTheme()
  const advanced = useExperience() === 'advanced'
  const [segment, setSegment] = useState<'debts' | 'receivables'>(() =>
    !state.debts.some((debt) => debt.balance > 0) &&
    state.receivables.some((item) => !item.collected)
      ? 'receivables'
      : 'debts',
  )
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
  const empty = debts ? !state.debts.length : !groups.length
  const pending = debts ? unpaid.length : receivables.length
  const balance = debts
    ? unpaid.reduce((sum, d) => sum + d.debt.balance, 0)
    : receivables.reduce((sum, r) => sum + receivableRemainingAmount(r), 0)
  const create = () =>
    debts ? root.navigate('DeudaFormSheet', {}) : root.navigate('PorCobrarFormSheet', {})
  const open = (debtId: string) =>
    propNavigation
      ? propNavigation.navigate('DeudaDetalle', { debtId })
      : plan.navigate('DeudaDetalle', { debtId })
  const openDebtor = useCallback(
    (debtorKey: string) =>
      propNavigation
        ? propNavigation.navigate('PorCobrarDeudor', { debtorKey })
        : plan.navigate('PorCobrarDeudor', { debtorKey }),
    [propNavigation, plan],
  )
  const split = layout.supportsColumns && !empty
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const summary = (
    <View
      layout={{
        paddingHorizontal: spacing.lg + spacing.xs,
        paddingTop: split ? spacing.lg : top,
        paddingBottom: spacing.lg,
        gap: spacing.md,
      }}
      style={{
        background: colors.primaryContainer,
        ...(split ? { cornerRadius: spacing.lg } : {}),
      }}
    >
      <SegmentedControl<'debts' | 'receivables'>
        fullWidth
        variant="tonal"
        options={[
          { value: 'debts', label: 'Debo' },
          { value: 'receivables', label: 'Me deben' },
        ]}
        value={segment}
        onChange={setSegment}
      />
      {pending > 0 ? (
        <PlanAmount
          hero
          label={debts ? 'Total por pagar' : 'Total por recibir'}
          value={formatCOP(balance)}
        />
      ) : null}
    </View>
  )
  const collection = (
    <>
      {empty ? (
        <EmptyStateCard
          title={debts ? 'Sin deudas registradas' : 'Sin cobros registrados'}
          description={
            debts
              ? 'Agrega una tarjeta o préstamo para consultar tus próximas cuotas.'
              : 'Anota quién te debe, cuánto y cuándo esperas recibirlo.'
          }
          primaryAction={{
            label: debts ? 'Agregar deuda' : 'Anotar lo que me deben',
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
              {debts ? (unpaid.length ? 'Próximas cuotas' : 'Sin cuotas pendientes') : 'Personas'}
            </Text>
            <Button
              title={debts ? '+ Nueva' : '+ Agregar'}
              variant="ghost"
              accessibilityLabel={debts ? 'Nueva deuda' : 'Anotar lo que me deben'}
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
                    <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  </View>
                )
              })}
              {advanced && unpaid.length ? (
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
              ) : null}
            </>
          ) : (
            groups.map((group) => (
              <ReceivableGroupCard key={group.key} group={group} onOpen={openDebtor} />
            ))
          )}
        </>
      )}
    </>
  )
  const assistant = pending > 0 ? <AssistantLink query={debts ? 'debts' : 'receivables'} /> : null
  const tools =
    debts && (advanced || !empty) ? (
      <View layout={{ paddingTop: spacing.sm }}>
        {advanced ? (
          <PlanLine
            title="Simular un crédito"
            icon="compare"
            onPress={() => plan.navigate('CreditSimulatorSheet')}
          />
        ) : null}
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
            title="Vista de tarjetas"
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
    ) : null
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <AdaptiveScrollColumns
        split={split}
        top={top}
        bottom={getFloatingBottomContentOffset(insets.bottom, layout.adaptive)}
        onScroll={header.onScroll}
        first={
          <>
            {summary}
            {split ? (
              <View layout={{ gap: spacing.sm, paddingTop: spacing.sm }}>
                {assistant}
                {tools}
              </View>
            ) : null}
          </>
        }
        second={
          <ConnectedSurface detached={split} backdropColor={colors.primaryContainer}>
            <View layout={{ gap: spacing.sm }}>
              {collection}
              {split ? null : assistant}
              {split ? null : tools}
            </View>
          </ConnectedSurface>
        }
      />
      <FloatingHeader
        title="Deudas y cobros"
        scroll={header}
        showSidebarButton={false}
        leftContent={<SheetBackButton label="Volver" onPress={() => navigation.goBack()} />}
      />
    </View>
  )
}
