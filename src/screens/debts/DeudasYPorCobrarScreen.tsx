import { useNavigation } from 'nitro-ui-navigation'
import { Text, useSafeAreaInsets, View, type ViewRef } from 'nitro-ui-renderer'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import {
  Button,
  EmptyStateCard,
  EnteringView,
  FloatingBackButton,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SegmentedControl,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { ConnectedSurface } from '../../components/ui/TabSurface'
import { generateDebtSchedule } from '../../domain/amortization'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { normalizeDebtorKey } from '../../domain/receivable'
import type {
  DebtsStackParamList,
  PlanStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useExperience, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useProfileRegistry } from '../../state/ProfileStore'
import { useTheme } from '../../theme/tokens'
import { groupUpcomingDebts } from './creditorGroups'
import { DebtCardPager } from './DebtCardPager'
import { ReceivableGroupCard } from './ReceivableGroupCard'
import { ReceivableSummary } from './ReceivableSummary'
import { type CollectionBucket, receivableBreakdown } from './receivableBreakdown'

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
  const { isBusiness } = useProfileRegistry()
  const todayISO = useTodayISO()
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)
  const { colors, radii, spacing, typography } = useTheme()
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
  const [bucket, setBucket] = useState<CollectionBucket>()
  const breakdown = useMemo(
    () => receivableBreakdown(state.receivables, todayISO),
    [state.receivables, todayISO],
  )
  const selected = !debts && bucket && breakdown.totals[bucket] > 0 ? bucket : undefined
  const groups = useMemo(() => breakdown.groupsFor(selected), [breakdown, selected])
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
  const creditors = useMemo(() => groupUpcomingDebts(unpaid), [unpaid])
  const byDebtor = useMemo(() => new Map(groups.map((group) => [group.key, group])), [groups])
  const receivables = state.receivables.filter((r) => !r.collected)
  const empty = debts ? !state.debts.length : !groups.length
  const pending = debts ? unpaid.length : receivables.length
  const balance = unpaid.reduce((sum, d) => sum + d.debt.balance, 0)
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
          { value: 'debts', label: isBusiness ? 'Por pagar' : 'Debo' },
          { value: 'receivables', label: isBusiness ? 'Clientes' : 'Me deben' },
        ]}
        value={segment}
        onChange={(value) => {
          setBucket(undefined)
          setSegment(value)
        }}
      />
      {!debts && !empty ? (
        <ReceivableSummary breakdown={breakdown} selected={selected} onChange={setBucket} />
      ) : debts && pending > 0 ? (
        <PlanAmount hero label="Total por pagar" value={formatCOP(balance)} />
      ) : null}
    </View>
  )
  const collection = (
    <>
      {empty ? (
        <EmptyStateCard
          title={
            debts
              ? isBusiness
                ? 'Sin cuentas por pagar'
                : 'Sin deudas registradas'
              : isBusiness
                ? 'Sin cobros a clientes'
                : 'Sin cobros registrados'
          }
          description={
            debts
              ? isBusiness
                ? 'Registra facturas de proveedores, préstamos o tarjetas del negocio.'
                : 'Agrega una tarjeta o préstamo para consultar tus próximas cuotas.'
              : isBusiness
                ? 'Anota qué clientes te deben, cuánto y cuándo esperas el pago.'
                : 'Anota quién te debe, cuánto y cuándo esperas recibirlo.'
          }
          primaryAction={{
            label: debts
              ? isBusiness
                ? 'Agregar cuenta por pagar'
                : 'Agregar deuda'
              : isBusiness
                ? 'Anotar cuenta de cliente'
                : 'Anotar lo que me deben',
            onPress: create,
          }}
        />
      ) : (
        <>
          <View
            layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Text
              layout={{ paddingTop: spacing.xs, paddingBottom: spacing.xs }}
              {...typography.titleLg}
              color={colors.onSurface}
            >
              {debts
                ? unpaid.length
                  ? 'Próximas cuotas'
                  : 'Sin cuotas pendientes'
                : `Personas (${groups.length})`}
            </Text>
            {selected ? (
              <Button
                title="Ver todas"
                size="sm"
                variant="ghost"
                onPress={() => setBucket(undefined)}
              />
            ) : null}
          </View>
          {debts ? (
            <>
              {creditors.map(({ key, creditor, total, rows }) => {
                const incoming = creditor ? byDebtor.get(normalizeDebtorKey(creditor)) : undefined
                const grouped = rows.length > 1 || !!incoming?.pendingTotal
                return (
                  <View key={key}>
                    {grouped && creditor ? (
                      <View layout={{ paddingTop: spacing.md, gap: spacing.xxs }}>
                        <Text {...typography.titleLg} color={colors.onSurface}>
                          {creditor}
                        </Text>
                        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                          {`Le debo ${formatCOP(total)}${rows.length > 1 ? ` en ${rows.length} deudas` : ''}`}
                        </Text>
                      </View>
                    ) : null}
                    {rows.map(({ debt, next }) => {
                      const overdue = !!next && next.dateISO < todayISO
                      const type = debt.kind === 'credit_card' ? 'Tarjeta de crédito' : 'Préstamo'
                      return (
                        <PlanLine
                          key={debt.id}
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
                                (!grouped && creditor ? creditor : type)
                              : (!grouped && creditor ? `${creditor} · ` : '') +
                                'Sin cuota activa · Saldo'
                          }
                          value={formatCOP(next?.payment ?? debt.balance)}
                          warning={overdue}
                          onPress={() => open(debt.id)}
                        />
                      )
                    })}
                    {incoming && incoming.pendingTotal > 0 ? (
                      <PlanLine
                        icon="receivable"
                        title="Me debe"
                        value={formatCOP(incoming.pendingTotal)}
                        onPress={() => openDebtor(incoming.key)}
                      />
                    ) : null}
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
              <ReceivableGroupCard
                key={group.key}
                group={group}
                recovered={selected === 'recovered'}
                onOpen={openDebtor}
              />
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
        {paid ? (
          <EnteringView key="paid-debts">
            {settled.map((debt) => (
              <PlanLine
                key={debt.id}
                title={debt.name}
                icon="checkCircle"
                onPress={() => open(debt.id)}
              />
            ))}
          </EnteringView>
        ) : null}
        {state.debts.length ? (
          <PlanLine
            title="Vista de tarjetas"
            icon="debts"
            onPress={() => setWallet(!wallet)}
            expanded={wallet}
          />
        ) : null}
        {wallet && state.debts.length ? (
          <EnteringView key="debt-wallet">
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
                    variant="ghost"
                    accessibilityLabel={debt.name}
                    layout={{
                      width: 44,
                      minHeight: 44,
                      paddingHorizontal: 0,
                      paddingVertical: 0,
                    }}
                    onPress={() => setActive(i)}
                    leftIcon={
                      <View
                        isUserInteractionEnabled={false}
                        layout={{ width: 7, height: 7 }}
                        style={{
                          background: active === i ? colors.primary : colors.outlineVariant,
                          cornerRadius: radii.full,
                        }}
                      />
                    }
                  />
                ))}
              </View>
            ) : null}
          </EnteringView>
        ) : null}
      </View>
    ) : null
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <AdaptiveScrollColumns
        contentRef={contentRef}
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
        title={isBusiness ? 'Proveedores y clientes' : 'Deudas y cobros'}
        scroll={header}
        blurSourceRef={contentRef}
        showSidebarButton={false}
        leftContent={<FloatingBackButton label="Volver" onPress={() => navigation.goBack()} />}
        actions={
          !empty
            ? {
                items: [
                  {
                    id: 'create',
                    label: debts
                      ? isBusiness
                        ? 'Nueva cuenta por pagar'
                        : 'Nueva deuda'
                      : isBusiness
                        ? 'Anotar cuenta de cliente'
                        : 'Anotar lo que me deben',
                    icon: 'plus',
                    onPress: create,
                  },
                ],
              }
            : undefined
        }
      />
    </View>
  )
}
