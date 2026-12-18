import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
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
  EmptyStateCard,
  EnteringView,
  FloatingBackButton,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  ProgressBar,
  useScrollingHeader,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { PlanLine } from '../../components/ui/PlanSummary'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP } from '../../domain/format'
import {
  groupReceivablesByDebtor,
  isReceivablePartiallyCollected,
  normalizeDebtorKey,
  type ReceivableGroup,
  receivableCollectedAmount,
  receivableProgressFraction,
  receivableRemainingAmount,
} from '../../domain/receivable'
import type { Receivable } from '../../domain/types'
import type {
  PlanStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  clearReceivableNoticeForDebtor,
  dismissReceivableNotice,
  useReceivableNotice,
} from './receivableNotice'
import { receivableShortDate, receivableTileIcon } from './receivablePresentation'

export interface PorCobrarDeudorScreenProps {
  navigation?: StackNavigationProp<PlanStackParamList, 'PorCobrarDeudor'>
  route?: ScreenRouteProp<PlanStackParamList, 'PorCobrarDeudor'>
}

type AnchorTarget = 'accounts' | 'surfaceTop'

interface HeroItemData {
  debtor: string
  sharedElementId: string
  hasPending: boolean
  pendingCount: number
  amountLabel: string
  overduePending: boolean
  overdueDateISO: string | null
  nextDateISO: string | null
  caption: string
  bottom: number
  horizontalPadding: number
}

interface SurfaceTopItemData {
  debtor: string
  noticeMessage: string | null
  inset: number
  radius: number
  anchorSignature: string | null
}

interface AccountsItemData {
  debtor: string
  todayISO: string
  pendingReceivables: Receivable[]
  inset: number
}

interface CollectedItemData {
  todayISO: string
  collectedReceivables: Receivable[]
  inset: number
}

interface FooterItemData {
  debtor: string
  inset: number
  bottomPadding: number
}

interface PorCobrarListTypes {
  hero: HeroItemData
  surfaceTop: SurfaceTopItemData
  accounts: AccountsItemData
  payable: { rows: { id: string; name: string; balance: number }[]; inset: number }
  collected: CollectedItemData
  footer: FooterItemData
}

const TILE_SIZE = 44
const HERO_BASE_FONT_SIZE = 36

const HeroBlock = memo(function HeroBlock({
  data,
  onSeeAccounts,
  onCollect,
  onNewAccount,
}: {
  data: HeroItemData
  onSeeAccounts: () => void
  onCollect: () => void
  onNewAccount: () => void
}) {
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const scaledLength = data.amountLabel.length * fontScale
  const baseSize =
    scaledLength <= 10
      ? 36
      : scaledLength <= 11
        ? 34
        : scaledLength <= 12
          ? 32
          : scaledLength <= 13
            ? 30
            : 28
  const displayScale = typography.displayLg.fontSize / HERO_BASE_FONT_SIZE
  const fontSize = Math.round(baseSize * displayScale)
  const lineHeight = Math.round(
    fontSize * (typography.displayLg.lineHeight / typography.displayLg.fontSize),
  )
  const pendingCountLabel =
    data.pendingCount === 1 ? '1 cobro pendiente' : `${data.pendingCount} cobros pendientes`
  const collectLabel =
    data.pendingCount === 1
      ? `Registrar cobro de 1 cuenta de ${data.debtor}`
      : `Registrar cobro de ${data.pendingCount} cuentas de ${data.debtor}`
  return (
    <View
      layout={{
        paddingHorizontal: data.horizontalPadding,
        paddingBottom: data.bottom,
        alignItems: 'center',
        gap: spacing.sm,
      }}
      style={{ background: colors.primaryContainer }}
    >
      <Text
        {...typography.titleLg}
        color={colors.onSurfaceVariant}
        textAlign="center"
        layout={{ alignSelf: 'stretch' }}
      >
        {data.hasPending ? `${data.debtor} te debe` : `${data.debtor} te pagó`}
      </Text>
      <SharedElement id={data.sharedElementId}>
        <Text
          {...typography.displayLg}
          fontSize={fontSize}
          lineHeight={lineHeight}
          font={fonts.tabularBold}
          color={colors.onSurface}
          textAlign="center"
          numberOfLines={1}
        >
          {data.amountLabel}
        </Text>
      </SharedElement>
      <View
        layout={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
        }}
      >
        {data.hasPending ? (
          <>
            <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
              {pendingCountLabel}
            </Text>
            <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
              ·
            </Text>
            {data.overduePending ? (
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                <Icon
                  name="calendar"
                  resizeMode="contain"
                  layout={{ width: 14, height: 14 }}
                  style={{ tintColor: colors.error }}
                />
                <Text {...typography.bodyMd} fontWeight="semibold" color={colors.error}>
                  {`Cobro vencido el ${data.overdueDateISO ? receivableShortDate(data.overdueDateISO) : ''}`}
                </Text>
              </View>
            ) : (
              <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                {`Próximo cobro el ${data.nextDateISO ? receivableShortDate(data.nextDateISO) : ''}`}
              </Text>
            )}
          </>
        ) : (
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            Nada pendiente por cobrar
          </Text>
        )}
      </View>
      {data.caption ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} textAlign="center">
          {data.caption}
        </Text>
      ) : null}
      {data.pendingCount > 1 ? (
        <Button
          variant="ghost"
          title="Ver pendientes"
          accessibilityLabel={`Ver lo que me debe ${data.debtor}`}
          rightIcon={
            <Icon
              name="arrowRight"
              resizeMode="contain"
              layout={{ width: 16, height: 16 }}
              style={{ tintColor: colors.primary }}
            />
          }
          onPress={onSeeAccounts}
          layout={{ alignSelf: 'center' }}
        />
      ) : null}
      <Button
        size="lg"
        fullWidth
        title={data.hasPending ? 'Registrar cobro' : 'Anotar otra deuda'}
        accessibilityLabel={data.hasPending ? collectLabel : `Anotar lo que me debe ${data.debtor}`}
        onPress={data.hasPending ? onCollect : onNewAccount}
        layout={{ minHeight: 52 }}
      />
    </View>
  )
})

function AssistantRow({ debtor, onPress }: { debtor: string; onPress: () => void }) {
  const { colors, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `Preguntar al asistente cuánto le puedo prestar a ${debtor} de manera segura`,
    'button',
    true,
    false,
    onPress,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 44,
        gap: spacing.sm,
      }}
    >
      <Icon
        name="sparkle"
        resizeMode="contain"
        layout={{ width: 18, height: 18 }}
        style={{ tintColor: colors.primary }}
      />
      <Text {...typography.titleMd} color={colors.primary} layout={{ flex: 1 }}>
        {`¿Cuánto le puedo prestar a ${debtor} de manera segura?`}
      </Text>
    </View>
  )
}

const SurfaceTopBlock = memo(function SurfaceTopBlock({
  data,
  onDismissNotice,
}: {
  data: SurfaceTopItemData
  onDismissNotice: () => void
}) {
  const { colors, spacing, radii, typography } = useTheme()
  return (
    <View style={{ background: colors.primaryContainer }}>
      <View
        isUserInteractionEnabled={false}
        layout={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: data.radius,
        }}
        style={{ background: colors.canvas }}
      />
      <View
        layout={{ paddingHorizontal: data.inset, paddingTop: spacing.lg }}
        style={{ background: colors.canvas, cornerRadius: data.radius }}
      >
        {data.noticeMessage ? (
          <EnteringView key={data.noticeMessage}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.sm + spacing.xxs,
                paddingLeft: spacing.md + spacing.xxs,
                paddingRight: spacing.sm - spacing.xxs,
                paddingVertical: spacing.xs + spacing.xxs,
                marginBottom: spacing.lg,
              }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.md }}
            >
              <Icon
                name="check"
                resizeMode="contain"
                layout={{ width: 20, height: 20 }}
                style={{ tintColor: colors.onPrimaryContainer }}
              />
              <Text
                {...typography.bodyMd}
                fontWeight="semibold"
                color={colors.onPrimaryContainer}
                layout={{ flex: 1 }}
              >
                {data.noticeMessage}
              </Text>
              <Button
                variant="ghost"
                accessibilityLabel="Cerrar aviso"
                onPress={onDismissNotice}
                layout={{ width: 44, height: 44, paddingHorizontal: 0 }}
                leftIcon={
                  <Icon
                    name="close"
                    resizeMode="contain"
                    layout={{ width: 18, height: 18 }}
                    style={{ tintColor: colors.onPrimaryContainer }}
                  />
                }
              />
            </View>
          </EnteringView>
        ) : null}
      </View>
    </View>
  )
})

const ReceivableAccountRow = memo(function ReceivableAccountRow({
  receivable,
  todayISO,
  isLast,
  onPress,
}: {
  receivable: Receivable
  todayISO: string
  isLast: boolean
  onPress: (receivableId: string) => void
}) {
  const { colors, spacing, radii, typography, fonts } = useTheme()
  const collected = receivable.collected
  const overdue = !collected && receivable.expectedDateISO < todayISO
  const partial = isReceivablePartiallyCollected(receivable)
  const collectedAmount = receivableCollectedAmount(receivable)
  const remaining = receivableRemainingAmount(receivable)
  const displayAmount = collected ? Math.max(0, receivable.amount) : remaining
  const referenceDateISO = collected
    ? (receivable.collectedAtISO ?? receivable.expectedDateISO)
    : receivable.expectedDateISO
  const shortDate = receivableShortDate(referenceDateISO)
  const subtitle = collected
    ? `Cobrado el ${shortDate}`
    : overdue
      ? `Vencida el ${shortDate}`
      : `Vence el ${shortDate}`
  const progressCaption =
    collectedAmount > 0
      ? `Cobrado ${formatCOP(collectedAmount)} de ${formatCOP(receivable.amount)}`
      : `Sin cobros · ${formatCOP(receivable.amount)} en total`
  const activate = useCallback(() => onPress(receivable.id), [onPress, receivable.id])
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: activate,
    pressedScale: 0.985,
  })
  const accessibilityLabel = collected
    ? `${receivable.title}, cobrado el ${shortDate}, ${formatCOP(receivable.amount)}. Ver opciones de cobro`
    : `${receivable.title}, saldo ${formatCOP(remaining)}, ${overdue ? 'vencida' : 'vence'} el ${shortDate}${partial ? ', parcial' : ''}. Ver opciones de cobro`
  useAccessibility(viewRef, accessibilityLabel, 'button', true, false, activate)
  const rowGap = spacing.sm + spacing.xxs
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      style={{ opacity: collected ? 0.65 : 1 }}
    >
      <View layout={{ paddingVertical: spacing.lg }}>
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: rowGap,
          }}
        >
          <View
            layout={{
              width: TILE_SIZE,
              height: TILE_SIZE,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
          >
            <Icon
              name={collected ? 'check' : receivableTileIcon(receivable.title)}
              resizeMode="contain"
              layout={{ width: 22, height: 22 }}
              style={{ tintColor: colors.primary }}
            />
          </View>
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={2}>
              {receivable.title}
            </Text>
            <Text
              {...typography.bodySm}
              color={overdue ? colors.error : colors.onSurfaceVariant}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          </View>
          <View layout={{ alignItems: 'flex-end', flexShrink: 0 }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.xs + spacing.xxs,
              }}
            >
              <Text
                {...typography.titleLg}
                font={fonts.tabularBold}
                color={collected ? colors.onSurfaceVariant : colors.primary}
                numberOfLines={1}
              >
                {formatCOP(displayAmount)}
              </Text>
              <Icon
                name="arrow"
                resizeMode="contain"
                layout={{ width: 16, height: 16 }}
                style={{ tintColor: colors.onSurfaceVariant }}
              />
            </View>
            {collected || partial || overdue ? (
              <View
                layout={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'flex-end',
                  gap: spacing.xxs,
                  marginTop: spacing.xs,
                }}
              >
                {collected ? (
                  <Badge label="Cobrado" tone="primary" size="sm" />
                ) : (
                  <>
                    {partial ? <Badge label="Parcial" tone="primary" size="sm" /> : null}
                    {overdue ? <Badge label="Vencida" tone="error" size="sm" /> : null}
                  </>
                )}
              </View>
            ) : null}
          </View>
        </View>
        {!collected ? (
          <View layout={{ marginLeft: TILE_SIZE + rowGap, marginTop: spacing.sm }}>
            <ProgressBar value={receivableProgressFraction(receivable)} height={6} />
            <Text
              {...typography.bodySm}
              color={colors.onSurfaceVariant}
              layout={{ marginTop: spacing.xxs }}
            >
              {progressCaption}
            </Text>
          </View>
        ) : null}
      </View>
      {!isLast ? (
        <View
          isUserInteractionEnabled={false}
          layout={{ height: 1 }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
})

const AccountsSection = memo(function AccountsSection({
  data,
  onNewAccount,
  onOpenAccount,
}: {
  data: AccountsItemData
  onNewAccount: () => void
  onOpenAccount: (receivableId: string) => void
}) {
  const { colors, typography } = useTheme()
  const count = data.pendingReceivables.length
  return (
    <View layout={{ paddingHorizontal: data.inset }} style={{ background: colors.canvas }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 44,
        }}
      >
        <Text {...typography.headlineLg} color={colors.onSurface}>
          Pendientes
        </Text>
        <Button
          variant="ghost"
          size="sm"
          title="+ Nueva"
          accessibilityLabel={`Anotar lo que me debe ${data.debtor}`}
          onPress={onNewAccount}
        />
      </View>
      <View>
        {data.pendingReceivables.map((receivable, index) => (
          <ReceivableAccountRow
            key={receivable.id}
            receivable={receivable}
            todayISO={data.todayISO}
            isLast={index === count - 1}
            onPress={onOpenAccount}
          />
        ))}
      </View>
    </View>
  )
})

const CollectedSection = memo(function CollectedSection({
  data,
  onOpenAccount,
}: {
  data: CollectedItemData
  onOpenAccount: (receivableId: string) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const count = data.collectedReceivables.length
  return (
    <View
      layout={{ paddingHorizontal: data.inset, paddingTop: spacing.xl }}
      style={{ background: colors.canvas }}
    >
      <View layout={{ minHeight: 44, justifyContent: 'center' }}>
        <Text {...typography.headlineLg} color={colors.onSurface}>
          Cobrado
        </Text>
      </View>
      <View>
        {data.collectedReceivables.map((receivable, index) => (
          <ReceivableAccountRow
            key={receivable.id}
            receivable={receivable}
            todayISO={data.todayISO}
            isLast={index === count - 1}
            onPress={onOpenAccount}
          />
        ))}
      </View>
    </View>
  )
})

const FooterBlock = memo(function FooterBlock({
  data,
  onAskAssistant,
}: {
  data: FooterItemData
  onAskAssistant: () => void
}) {
  const { colors, spacing } = useTheme()
  return (
    <View
      layout={{
        paddingHorizontal: data.inset,
        paddingTop: spacing.lg,
        paddingBottom: data.bottomPadding,
      }}
      style={{ background: colors.canvas }}
    >
      <AssistantRow debtor={data.debtor} onPress={onAskAssistant} />
    </View>
  )
})

function EmptyDebtorView({
  navigation,
}: {
  navigation: StackNavigationProp<PlanStackParamList, 'PorCobrarDeudor'>
}) {
  const { colors, spacing } = useTheme()
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const contentRef = useRef<ViewRef | null>(null)
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <View
        ref={contentRef}
        layout={{
          flex: 1,
          justifyContent: 'center',
          paddingHorizontal: spacing.pageMargin,
          paddingTop: top,
        }}
      >
        <EmptyStateCard
          title="Sin cobros registrados"
          description="Estos cobros ya no están disponibles."
          primaryAction={{
            label: 'Volver',
            onPress: () => navigation.goBack(),
          }}
        />
      </View>
      <FloatingHeader
        title="Me deben"
        blurSourceRef={contentRef}
        showSidebarButton={false}
        leftContent={
          <FloatingBackButton label="Volver a Me deben" onPress={() => navigation.goBack()} />
        }
      />
    </View>
  )
}

function PorCobrarDeudorBody({
  navigation,
  debtorKey,
}: {
  navigation: StackNavigationProp<PlanStackParamList, 'PorCobrarDeudor'>
  debtorKey: string
}) {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const normalizedKey = useMemo(() => normalizeDebtorKey(debtorKey), [debtorKey])
  const group = useMemo(
    () =>
      groupReceivablesByDebtor(state.receivables, todayISO).find(
        (entry) => entry.key === normalizedKey,
      ),
    [state.receivables, todayISO, normalizedKey],
  )

  useEffect(() => {
    return () => {
      clearReceivableNoticeForDebtor(normalizedKey)
    }
  }, [normalizedKey])

  if (!group) return <EmptyDebtorView navigation={navigation} />
  return <DebtorDetail navigation={navigation} group={group} todayISO={todayISO} />
}

function DebtorDetail({
  navigation,
  group,
  todayISO,
}: {
  navigation: StackNavigationProp<PlanStackParamList, 'PorCobrarDeudor'>
  group: ReceivableGroup
  todayISO: string
}) {
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const layout = useAdaptiveLayout()
  const { debts } = useFinancialState()
  const payable = useMemo(
    () =>
      debts
        .filter((d) => d.balance > 0 && d.creditor && normalizeDebtorKey(d.creditor) === group.key)
        .map(({ id, name, balance }) => ({ id, name, balance })),
    [debts, group.key],
  )
  const insets = useSafeAreaInsets()
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)
  const { colors, spacing, radii, typography } = useTheme()
  const notice = useReceivableNotice(group.key)
  const [anchor, setAnchor] = useState<{ type: AnchorTarget; alignment: number } | undefined>(
    undefined,
  )
  const lastAnchorRef = useRef<{ type: AnchorTarget; alignment: number } | null>(null)
  const requestAnchor = useCallback((type: AnchorTarget) => {
    const previous = lastAnchorRef.current
    const alignment = previous?.type === type && previous.alignment === 0 ? 0.0001 : 0
    lastAnchorRef.current = { type, alignment }
    setAnchor({ type, alignment })
  }, [])

  const seeAccounts = useCallback(() => {
    requestAnchor('accounts')
  }, [requestAnchor])

  const openAccount = useCallback(
    (receivableId: string) => {
      root.navigate('PorCobrarCuentaSheet', { receivableId })
    },
    [root],
  )

  const openNewAccount = useCallback(() => {
    root.navigate('PorCobrarFormSheet', { prefill: { debtor: group.debtor } })
  }, [root, group.debtor])

  const collectHeader = useCallback(() => {
    root.navigate('RegistrarCobroSheet', { debtorKey: group.key, origin: 'header' })
  }, [root, group.key])

  const askAssistant = useCallback(() => {
    const prompt = `¿Cuánto le puedo prestar a ${group.debtor} de manera segura?`
    root.navigate('MainTabs', {
      screen: 'AsistenteTab',
      params: {
        screen: 'Asistente',
        params: { prompt, linkId: String(Date.now()) },
      },
    })
  }, [root, group.debtor])

  const noticeId = notice?.id ?? null
  const seenNoticeIdRef = useRef<string | null>(noticeId)

  useLayoutEffect(() => {
    if (noticeId !== null && noticeId !== seenNoticeIdRef.current) {
      requestAnchor('surfaceTop')
    }
    seenNoticeIdRef.current = noticeId
  }, [noticeId, requestAnchor])

  const surfaceInset = spacing.lg + spacing.xs
  const radius = radii.xl + spacing.xs
  const heroBottom = spacing.xl
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const bottom = getFloatingBottomContentOffset(insets.bottom, layout.adaptive)
  const listItems = useMemo<ListItem<PorCobrarListTypes>[]>(() => {
    const hasPending = group.pendingReceivables.length > 0
    const pendingCount = group.pendingReceivables.length
    const pendingOriginal = group.pendingReceivables.reduce(
      (sum, receivable) => sum + Math.max(0, receivable.amount),
      0,
    )
    const pendingCollected = group.pendingReceivables.reduce(
      (sum, receivable) => sum + receivableCollectedAmount(receivable),
      0,
    )
    const caption =
      pendingCollected > 0
        ? `Ya pagó ${formatCOP(pendingCollected)} de ${formatCOP(pendingOriginal)}`
        : ''
    const items: ListItem<PorCobrarListTypes>[] = [
      {
        key: 'hero',
        type: 'hero',
        data: {
          debtor: group.debtor,
          sharedElementId: `receivable-${encodeURIComponent(group.key)}`,
          hasPending,
          pendingCount,
          amountLabel: formatCOP(group.heroTotal),
          overduePending: group.hasOverduePending,
          overdueDateISO: group.hasOverduePending
            ? (group.pendingReceivables[0]?.expectedDateISO ?? null)
            : null,
          nextDateISO: group.nextCollectionDateISO,
          caption,
          bottom: heroBottom,
          horizontalPadding: surfaceInset,
        },
      },
      {
        key: 'surfaceTop',
        type: 'surfaceTop',
        data: {
          debtor: group.debtor,
          noticeMessage: notice?.message ?? null,
          inset: surfaceInset,
          radius,
          anchorSignature: anchor ? `${anchor.type}:${anchor.alignment}` : null,
        },
      },
      {
        key: 'accounts',
        type: 'accounts',
        data: {
          debtor: group.debtor,
          todayISO,
          pendingReceivables: group.pendingReceivables,
          inset: surfaceInset,
        },
      },
      {
        key: 'payable',
        type: 'payable',
        data: { rows: payable, inset: surfaceInset },
      },
      {
        key: 'collected',
        type: 'collected',
        data: {
          todayISO,
          collectedReceivables: group.collectedReceivables,
          inset: surfaceInset,
        },
      },
      {
        key: 'footer',
        type: 'footer',
        data: {
          debtor: group.debtor,
          inset: surfaceInset,
          bottomPadding: bottom,
        },
      },
    ]
    return items.filter((item) => {
      if (item.type === 'accounts') return hasPending
      if (item.type === 'payable') return payable.length > 0
      return item.type !== 'collected' || group.collectedReceivables.length > 0
    })
  }, [group, payable, notice, todayISO, heroBottom, bottom, surfaceInset, radius, anchor])

  const listContentPadding = useMemo(() => ({ top }), [top])
  const [dataSource] = useState(() => createListDataSource<PorCobrarListTypes>())

  useLayoutEffect(() => {
    dataSource.replaceData(listItems, false)
  }, [dataSource, listItems])

  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const renderers = useMemo<ListRenderers<PorCobrarListTypes>>(
    () => ({
      hero: ({ item }) => (
        <HeroBlock
          data={item.data}
          onSeeAccounts={seeAccounts}
          onCollect={collectHeader}
          onNewAccount={openNewAccount}
        />
      ),
      surfaceTop: ({ item }) => (
        <SurfaceTopBlock data={item.data} onDismissNotice={dismissReceivableNotice} />
      ),
      accounts: ({ item }) => (
        <AccountsSection
          data={item.data}
          onNewAccount={openNewAccount}
          onOpenAccount={openAccount}
        />
      ),
      payable: ({ item }) => (
        <View
          layout={{ paddingHorizontal: item.data.inset, paddingTop: spacing.lg }}
          style={{ background: colors.canvas }}
        >
          <Text {...typography.headlineLg} color={colors.onSurface}>
            {item.data.rows.length > 1
              ? `Le debo ${formatCOP(item.data.rows.reduce((sum, row) => sum + row.balance, 0))}`
              : 'Le debo'}
          </Text>
          {item.data.rows.map((row) => (
            <PlanLine
              key={row.id}
              icon="debts"
              title={row.name}
              value={formatCOP(row.balance)}
              onPress={() => navigation.navigate('DeudaDetalle', { debtId: row.id })}
            />
          ))}
        </View>
      ),
      collected: ({ item }) => <CollectedSection data={item.data} onOpenAccount={openAccount} />,
      footer: ({ item }) => <FooterBlock data={item.data} onAskAssistant={askAssistant} />,
    }),
    [
      seeAccounts,
      collectHeader,
      openNewAccount,
      askAssistant,
      openAccount,
      colors,
      spacing,
      typography,
      navigation,
    ],
  )

  const anchorItem = useMemo<
    (Pick<ListItem<PorCobrarListTypes>, 'type' | 'key'> & { alignment?: number }) | undefined
  >(
    () =>
      anchor && (anchor.type !== 'accounts' || group.pendingReceivables.length > 0)
        ? { type: anchor.type, key: anchor.type, alignment: anchor.alignment }
        : undefined,
    [anchor, group.pendingReceivables.length],
  )

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <View ref={contentRef} layout={{ flex: 1 }}>
        <List
          dataSource={dataSource}
          renderers={renderers}
          onScroll={header.onScroll}
          anchorItem={anchorItem}
          contentPadding={listContentPadding}
          estimatedItemSize={140}
          showsVerticalScrollIndicator={false}
          layout={{ flex: 1 }}
          style={{ background: colors.primaryContainer }}
        />
      </View>
      <FloatingHeader
        title="Me deben"
        scroll={header}
        blurSourceRef={contentRef}
        showSidebarButton={false}
        leftContent={
          <FloatingBackButton label="Volver a Me deben" onPress={() => navigation.goBack()} />
        }
      />
    </View>
  )
}

export function PorCobrarDeudorScreen({
  navigation: propNavigation,
  route: propRoute,
}: PorCobrarDeudorScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<PlanStackParamList, 'PorCobrarDeudor'>>()
  const hookRoute = useRoute<ScreenRouteProp<PlanStackParamList, 'PorCobrarDeudor'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute
  const { debtorKey } = route.params
  return <PorCobrarDeudorBody key={debtorKey} navigation={navigation} debtorKey={debtorKey} />
}
