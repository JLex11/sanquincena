import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useRef } from 'react'
import { Button, Card, SettingsRow, SheetFormLayout } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { previousCycleLabel } from '../../domain/payCycle'
import { totalPocketBalance } from '../../domain/pockets'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  HoyStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useClosingSummary,
  useFinancialActions,
  useFinancialState,
  usePayCycle,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { clearClosingLiveSession, setClosingLiveSession } from '../../state/liveSession'
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'

const DEEP_LINK_DELAY_MS = 180

function SummaryCell({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone?: 'primary' | 'error'
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const color =
    tone === 'error' ? colors.error : tone === 'primary' ? colors.primary : colors.onSurface
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
      }}
    >
      <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
        {label}
      </Text>
      <Text
        color={color}
        font={fonts.tabularBold}
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        layout={{ flexShrink: 1 }}
        textAlign="end"
      >
        {formatCOP(value, { signed: value < 0 })}
      </Text>
    </View>
  )
}

export function CierreQuincenaSheet() {
  const navigation = useNavigation<StackNavigationProp<HoyStackParamList, 'CierreQuincenaSheet'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<HoyStackParamList, 'CierreQuincenaSheet'>>()
  const closing = useClosingSummary()
  const balance = totalPocketBalance(useFinancialState())
  const cycle = usePayCycle()
  const title = cycle.days.length === 2 ? 'Cierre de quincena' : 'Cierre de ciclo'
  const { dismissClosing } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const summary = closing.summary
  const { pendingCount: inboxPending } = useInbox()
  const { openCount: receiptsOpen } = useReceipts()
  const liveTotalRef = useRef<number | null>(null)
  const liveActivePeriodRef = useRef<string | null>(null)
  const summaryReady = summary !== null && summary.periodKey === route.params.periodKey
  const liveCountsRef = useRef({ inboxPending, receiptsOpen })
  liveCountsRef.current = { inboxPending, receiptsOpen }
  const liveSummaryRef = useRef(summary)
  liveSummaryRef.current = summary

  // Opt-in live surface: capture the pending total when this closing session
  // starts so LiveActivitySync can publish draining progress until unmount.
  // Counts keep flowing through the sync's own hooks; this effect only marks
  // the session window.
  // biome-ignore lint/correctness/useExhaustiveDependencies: summaryReady is a deliberate activation trigger when the summary arrives after mount.
  useEffect(() => {
    const current = liveSummaryRef.current
    if (current === null || current.periodKey !== route.params.periodKey) return
    // Recapture the total when the period changes under a mounted sheet, and
    // activate also when the summary only becomes ready after first mount
    // (summaryReady flips the dependency).
    if (liveActivePeriodRef.current !== current.periodKey) {
      liveActivePeriodRef.current = current.periodKey
      liveTotalRef.current =
        liveCountsRef.current.inboxPending +
        liveCountsRef.current.receiptsOpen +
        current.pendingCount
    }
    setClosingLiveSession({
      active: true,
      periodKey: current.periodKey,
      totalAtMount: liveTotalRef.current ?? 0,
    })
    return () => clearClosingLiveSession(current.periodKey)
  }, [route.params.periodKey, summaryReady])

  const close = () => navigation.goBack()

  if (summary === null || summary.periodKey !== route.params.periodKey) {
    return (
      <SheetFormLayout
        title={title}
        subtitle="No hay un período para cerrar."
        onClose={close}
        footer={<Button title="Listo" variant="primary" onPress={close} />}
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          {`Todavía no hay fechas suficientes para revisar ${previousCycleLabel(cycle)}.`}
        </Text>
      </SheetFormLayout>
    )
  }

  const openPending = () => {
    const navigateNested = rootNavigation.navigate as unknown as (
      name: string,
      params: unknown,
    ) => void
    navigation.goBack()
    setTimeout(() => {
      markExplicitSubPageNavigation()
      navigateNested('MainTabs', {
        screen: 'PlanTab',
        params: {
          screen: 'LineaTemporalHome',
          params: {
            initialRange: { startISO: summary.startISO, endISO: summary.endISO, scheduled: true },
            initialFilter: 'expense',
            initialRecordStatus: 'pending',
            linkId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          },
        },
      })
    }, DEEP_LINK_DELAY_MS)
  }

  const finish = () => {
    dismissClosing(summary.periodKey)
    close()
  }

  return (
    <SheetFormLayout
      title={title}
      subtitle={`Del ${formatSpanishDate(summary.startISO, 'medium')} al ${formatSpanishDate(summary.endISO, 'medium')}`}
      onClose={close}
      footer={
        <View layout={{ gap: spacing.sm }}>
          {summary.movementCount > 0 ? (
            <Button
              title="Ver movimientos"
              variant="secondary"
              onPress={() => navigation.replace('Historial', { initialPeriod: 'previous' })}
            />
          ) : null}
          <Button title="Listo, ya lo revisé" variant="primary" onPress={finish} />
        </View>
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
            >
              Cómo te fue
            </Text>
          </View>
          <View layout={{ gap: spacing.xs }}>
            <SummaryCell label="Ingresos" value={summary.income} tone="primary" />
            <SummaryCell label="Gastos" value={-summary.expenses} />
            <SummaryCell
              label="Diferencia"
              value={summary.net}
              tone={summary.net < 0 ? 'error' : summary.net > 0 ? 'primary' : undefined}
            />
          </View>
        </Card>

        <SettingsRow
          title="Revisar saldo actual"
          subtitle={formatCOP(balance)}
          isLast
          onPress={() => navigation.navigate('AjustarSaldoSheet')}
        />

        {summary.topCategories.length > 0 ? (
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              En qué se fue
            </Text>
            {summary.topCategories.map((item) => (
              <View
                key={item.category}
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  numberOfLines={1}
                  layout={{ flex: 1 }}
                >
                  {item.category}
                </Text>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight="semibold"
                  numberOfLines={1}
                >
                  {formatCOP(item.amount)}
                </Text>
              </View>
            ))}
          </Card>
        ) : null}

        {summary.pendingCount > 0 ? (
          <SettingsRow
            title={
              summary.pendingCount === 1
                ? '1 pago pendiente'
                : `${summary.pendingCount} pagos pendientes`
            }
            subtitle={formatCOP(summary.pendingAmount)}
            isLast
            onPress={openPending}
          />
        ) : null}

        {summary.notes.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            {summary.notes.map((note) => (
              <Text
                key={note}
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
              >
                {note}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
