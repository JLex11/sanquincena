import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useRef } from 'react'
import { Badge, Button, Card, SheetFormLayout } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { payCycleCopy } from '../../domain/payCycle'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  HoyStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useClosingSummary, useFinancialActions, usePayCycle } from '../../state/financialSelectors'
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
  const cycle = usePayCycle()
  const cycleCopy = payCycleCopy(cycle)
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
        title={`Cierre de ${cycleCopy.demonstrative}`}
        subtitle="No hay un período para cerrar."
        onClose={close}
        footer={<Button title="Listo" variant="primary" onPress={close} />}
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          {`Todavía no tienes dos pagos registrados para cerrar ${cycleCopy.demonstrative}.`}
        </Text>
      </SheetFormLayout>
    )
  }

  const openMovements = () => {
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
            initialRange: { startISO: summary.startISO, endISO: summary.endISO },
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
      title={`Cierre de ${cycleCopy.demonstrative}`}
      subtitle={`Del ${formatSpanishDate(summary.startISO, 'medium')} al ${formatSpanishDate(summary.endISO, 'medium')}`}
      onClose={close}
      footer={
        <View layout={{ gap: spacing.sm }}>
          <Button title="Ver movimientos" variant="secondary" onPress={openMovements} />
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
            <Badge
              label={summary.net < 0 ? 'Déficit' : summary.net > 0 ? 'Superávit' : 'En equilibrio'}
              tone={summary.net < 0 ? 'error' : summary.net > 0 ? 'primary' : 'neutral'}
              size="sm"
            />
          </View>
          <View layout={{ gap: spacing.xs }}>
            <SummaryCell label="Entró" value={summary.income} tone="primary" />
            <SummaryCell label="Salió" value={-summary.expenses} />
            <SummaryCell
              label="Quedó"
              value={summary.net}
              tone={summary.net < 0 ? 'error' : summary.net > 0 ? 'primary' : undefined}
            />
          </View>
        </Card>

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
          <Card variant="warning" padding={spacing.lg} layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onWarningContainer}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              {summary.pendingCount === 1
                ? 'Quedó 1 pago pendiente'
                : `Quedaron ${summary.pendingCount} pagos pendientes`}
            </Text>
            <Text
              color={colors.onWarningContainer}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {formatCOP(summary.pendingAmount)} sin registrar. Revísalos antes de que se acumulen.
            </Text>
          </Card>
        ) : null}

        {summary.notes.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              Para la próxima
            </Text>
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
