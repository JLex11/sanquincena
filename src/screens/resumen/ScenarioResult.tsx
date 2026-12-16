import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { type ChartScrubReadout, ProjectionChart } from '../../components/ProjectionChart'
import {
  Button,
  Card,
  EnteringView,
  QuickActionMenu,
  useDisclosureChevron,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { daysInTwelveMonthHorizon, formatCOP, formatSpanishDate } from '../../domain/format'
import { useFinancialActions, useHorizonDays } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  type Distribution,
  debtProjection,
  presentScenario,
  type ScenarioResultProps,
} from './scenarioPresentation'

const heroIcon: Record<ScenarioResultProps['intent'], IconName> = {
  purchase: 'checkCircle',
  debt: 'calendarCheck',
  income: 'trendUp',
  expense: 'wallet',
  financing: 'debts',
  'income-delay': 'calendarClock',
  'adjust-rule': 'piggyBank',
  custom: 'layers',
}

function SplitBar({ data }: { data: Distribution }) {
  const { colors, spacing, typography, radii, fonts, isDark } = useTheme()
  const total = data.leftAmount + data.rightAmount
  if (total <= 0) return null
  const expense = data.kind === 'expense'
  const parts = [
    {
      title: data.left,
      value: data.leftAmount,
      fill: expense ? (isDark ? colors.secondary : colors.secondaryContainer) : colors.primary,
    },
    {
      title: data.right,
      value: data.rightAmount,
      fill: expense ? colors.primary : colors.warning,
    },
  ]
  return (
    <View layout={{ gap: spacing.md }}>
      <View
        layout={{
          flexDirection: 'row',
          height: spacing.md + spacing.xxs,
          gap: spacing.xxs,
          overflow: 'hidden',
        }}
        style={{ cornerRadius: radii.full }}
      >
        {parts.map((p) =>
          p.value > 0 ? (
            <View key={p.title} layout={{ flex: p.value / total }} style={{ background: p.fill }} />
          ) : null,
        )}
      </View>
      <View layout={{ flexDirection: 'row', gap: spacing.sm, justifyContent: 'space-between' }}>
        {parts.map((p) => (
          <View key={p.title} layout={{ flexShrink: 1, gap: spacing.xs }}>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <View
                layout={{ width: spacing.sm, height: spacing.sm }}
                style={{ background: p.fill, cornerRadius: radii.full }}
              />
              <Text
                {...typography.bodySm}
                color={colors.onSurfaceVariant}
                layout={{ flexShrink: 1 }}
              >
                {p.title}
              </Text>
            </View>
            <Text {...typography.titleLg} font={fonts.textTabular} color={colors.onSurface}>
              {formatCOP(p.value)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

type Result = ReturnType<typeof presentScenario>

function ChartPanel({
  props,
  result,
  setScrub,
}: {
  props: ScenarioResultProps
  result: Result
  setScrub: (readout: ChartScrubReadout | null) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const { setHorizonDays } = useFinancialActions()
  const horizonDays = useHorizonDays()
  const [open, setOpen] = useState(false)
  const [focus, setFocus] = useState(true)
  const [capitalDays, setCapitalDays] = useState<90 | 365 | undefined>()
  const arrow = useRef<ViewRef | null>(null)
  useDisclosureChevron(arrow, open)
  const toggle = () => setOpen((value) => !value)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: toggle })
  const { debt, delay, overlay } = result
  const focusLabel = debt
    ? debt.paidOff
      ? 'Hasta saldar'
      : '36 meses'
    : delay
      ? 'Días del retraso'
      : undefined
  const focused = debt ? capitalDays === undefined : !!delay && focus
  const selected = debt ? capitalDays : horizonDays
  const options = [
    ...(focusLabel
      ? [
          {
            label: focusLabel,
            active: focused,
            onPress: () => {
              setCapitalDays(undefined)
              setFocus(true)
            },
          },
        ]
      : []),
    ...([90, 365] as const).map((days) => ({
      label: days === 90 ? '90 días' : '12 meses',
      active: !focused && days === selected,
      onPress: () => {
        if (debt) setCapitalDays(days)
        else {
          setFocus(false)
          setHorizonDays(days)
        }
      },
    })),
  ]
  const label = options.find((item) => item.active)?.label
  useAccessibility(viewRef, `Periodo del gráfico, ${label}`, 'button', true, open, toggle)
  const [points, simulatedPoints] = useMemo(() => {
    if (debt && capitalDays) {
      const limit = capitalDays === 365 ? daysInTwelveMonthHorizon(props.todayISO) : capitalDays
      return [debt.fullPoints.slice(0, limit), debt.fullSimulatedPoints.slice(0, limit)] as const
    }
    if (delay && !focus) return [props.base.points, props.scenario.points] as const
    return [result.points, result.simulatedPoints] as const
  }, [debt, delay, focus, capitalDays, props.base, props.scenario, props.todayISO, result])
  if (!points.length) return null
  return (
    <View>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.xs,
        }}
      >
        <Text {...typography.titleMd} color={colors.onSurface} layout={{ flexShrink: 1 }}>
          {overlay.capital ? 'Capital pendiente' : 'Saldo proyectado'}
        </Text>
        <View
          ref={viewRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled
          layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
        >
          <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
            {label}
          </Text>
          <View ref={arrow} layout={{ width: spacing.lg, height: spacing.lg }}>
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: spacing.lg, height: spacing.lg }}
              style={{ tintColor: colors.onSurfaceVariant }}
            />
          </View>
        </View>
      </View>
      <QuickActionMenu
        actions={options}
        open={open}
        anchorRef={viewRef}
        onDismiss={() => setOpen(false)}
        onSelect={(action) => {
          action.onPress()
          setOpen(false)
          setScrub(null)
        }}
      />
      <ProjectionChart
        height={props.intent === 'purchase' ? 172 : 196}
        points={points}
        simulatedPoints={simulatedPoints}
        liquidityFloor={overlay.capital ? 0 : props.state.liquidityFloor}
        horizonDays={capitalDays ?? horizonDays}
        scenarioOverlay={overlay}
        onScrubChange={setScrub}
        hapticCues
      />
    </View>
  )
}

export const ScenarioResult = memo(function ScenarioResult(
  props: ScenarioResultProps & { onCompare?: () => void },
) {
  const { state, intent, patch, todayISO } = props
  const { colors, spacing, typography, fonts, radii } = useTheme()
  const [scrub, setScrub] = useState<ChartScrubReadout | null>(null)
  const debtBase = useMemo(
    () => (intent === 'debt' ? debtProjection(state, todayISO) : undefined),
    [state, todayISO, intent],
  )
  const result = useMemo(
    () =>
      presentScenario(
        props,
        debtBase,
        debtBase ? debtProjection(state, todayISO, patch) : undefined,
      ),
    [props, debtBase, state, todayISO, patch],
  )
  const { hero, warning, distribution, overlay } = result
  const headline =
    scrub?.simulatedTotal !== undefined
      ? {
          label: `${formatSpanishDate(scrub.dateISO, 'short')} · ${overlay.capital ? 'Capital pendiente' : intent === 'purchase' ? 'Saldo con la compra' : 'Saldo simulado'}`,
          value: formatCOP(scrub.simulatedTotal),
          detail: `${intent === 'purchase' ? 'Sin compra' : 'Sin cambios'} ${formatCOP(scrub.total)} · Diferencia ${formatCOP(scrub.simulatedTotal - scrub.total, { signed: true })}`,
          warning: false,
        }
      : hero
  const tint = headline.warning ? colors.onWarningContainer : colors.primary
  return (
    <View layout={{ gap: spacing.lg }}>
      <View layout={{ gap: spacing.xs, position: 'relative' }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <Icon
            name={scrub ? 'calendar' : headline.warning ? 'alert' : heroIcon[intent]}
            resizeMode="contain"
            layout={{ width: spacing.lg, height: spacing.lg }}
            style={{ tintColor: tint }}
          />
          <Text {...typography.titleMd} color={tint} layout={{ flexShrink: 1 }}>
            {headline.label}
          </Text>
        </View>
        <Text
          {...(headline.value.length > 16 ? typography.displayLgMobile : typography.displayLg)}
          layout={{ marginRight: props.onCompare ? 44 : 0 }}
          fontWeight="semibold"
          font={fonts.textTabular}
          color={colors.onSurface}
        >
          {headline.value}
        </Text>
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          {headline.detail}
        </Text>
        {props.onCompare ? (
          <Button
            variant="ghost"
            accessibilityLabel="Ver comparación detallada"
            onPress={props.onCompare}
            layout={{
              position: 'absolute',
              right: 0,
              top: spacing.lg,
              width: 44,
              height: 44,
              paddingHorizontal: 0,
            }}
            leftIcon={
              <Icon
                name="compare"
                resizeMode="contain"
                layout={{ width: 21, height: 21 }}
                style={{ tintColor: colors.onSurfaceVariant }}
              />
            }
          />
        ) : null}
      </View>
      {distribution ? <SplitBar data={distribution} /> : null}
      {warning && intent !== 'financing' ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            padding: spacing.md,
            gap: spacing.sm,
          }}
          style={{ background: colors.warningContainer, cornerRadius: radii.md }}
        >
          <Icon
            name="alert"
            layout={{ width: spacing.lg, height: spacing.lg }}
            style={{ tintColor: colors.onWarningContainer }}
          />
          <Text {...typography.labelLg} color={colors.onWarningContainer} layout={{ flex: 1 }}>
            {warning}
          </Text>
        </View>
      ) : null}
      {intent !== 'financing' ? (
        <ChartPanel props={props} result={result} setScrub={setScrub} />
      ) : null}
    </View>
  )
})

export const ScenarioFootnote = memo(function ScenarioFootnote(props: ScenarioResultProps) {
  const { colors, spacing, radii, typography } = useTheme()
  const [expanded, setExpanded] = useState(false)
  const [scrub, setScrub] = useState<ChartScrubReadout | null>(null)
  const chevron = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevron, expanded)
  const result = useMemo(() => presentScenario(props), [props])
  const { delay, warning } = result
  const payments = delay?.payments ?? []
  const financing = props.intent === 'financing'
  if (!financing && !payments.length) return null
  const amount = payments.reduce((sum, item) => sum - item.amount, 0)
  const names = payments
    .slice(0, 2)
    .map((item) => item.title)
    .join(' y ')
  const margin = props.insight.margin
  const minDate = margin.scenarioDateISO
  const marginLabel = props.state.liquidityFloor > 0 ? 'Margen mínimo' : 'Saldo mínimo'
  const title = financing
    ? warning
      ? 'Revisa el efecto de la cuota'
      : 'La cuota cabe en tu presupuesto'
    : `${payments.length} ${payments.length === 1 ? 'pago' : 'pagos'} antes de recibir ${delay?.name || 'el ingreso'}`
  const detail = financing
    ? (warning ??
      `${marginLabel} de ${formatCOP(margin.scenario)}${minDate ? ` · ${formatSpanishDate(minDate, 'short')}` : ''}`)
    : `${names}${payments.length > 2 ? ` y ${payments.length - 2} más` : ''} · ${formatCOP(amount)}`
  const reading =
    financing && scrub?.simulatedTotal !== undefined
      ? `${formatSpanishDate(scrub.dateISO, 'short')} · ${formatCOP(scrub.simulatedTotal)} · ${formatCOP(scrub.simulatedTotal - scrub.total, { signed: true })}`
      : detail
  const caution = !financing || !!warning
  const tint = caution ? colors.onWarningContainer : colors.primary
  const fill = caution ? colors.warningContainer : colors.primaryContainer
  return (
    <View layout={{ gap: spacing.sm }}>
      <Card
        padding={spacing.md}
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
        style={{ background: fill, borderColor: fill, cornerRadius: radii.md }}
        accessibilityLabel={`${title}. ${detail}. ${expanded ? 'Ocultar' : 'Ver'} ${financing ? 'saldo proyectado' : 'pagos'}`}
        onPress={() => {
          setScrub(null)
          setExpanded((value) => !value)
        }}
      >
        <Icon
          name={financing ? (warning ? 'alert' : 'resumen') : 'calendarClock'}
          resizeMode="contain"
          layout={{ width: 20, height: 20 }}
          style={{ tintColor: tint }}
        />
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text {...typography.titleMd} color={tint}>
            {title}
          </Text>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {reading}
          </Text>
        </View>
        <View ref={chevron} layout={{ width: spacing.lg, height: spacing.lg }}>
          <Icon
            name="arrow"
            resizeMode="contain"
            layout={{ width: spacing.lg, height: spacing.lg }}
            style={{ tintColor: tint }}
          />
        </View>
      </Card>
      {expanded ? (
        <EnteringView layout={{ gap: spacing.sm }}>
          {financing ? (
            <ChartPanel props={props} result={result} setScrub={setScrub} />
          ) : (
            payments.map((p) => (
              <View
                key={p.key}
                layout={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}
              >
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {formatSpanishDate(p.dateISO, 'short')}
                </Text>
                <Text {...typography.bodyMd} layout={{ flex: 1 }} color={colors.onSurface}>
                  {p.title}
                </Text>
                <Text {...typography.labelLg} color={colors.onSurface}>
                  {formatCOP(-p.amount)}
                </Text>
              </View>
            ))
          )}
        </EnteringView>
      ) : null}
    </View>
  )
})
