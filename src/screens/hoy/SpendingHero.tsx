import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import { HeroChartBackground } from '../../components/HeroChartBackground'
import {
  AnimatedHeight,
  Button,
  EnteringView,
  FloatingPill,
  useDisclosureChevron,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { formatCOP } from '../../domain/format'
import { projectedChartSeries } from '../../domain/homeWidget'
import { useProjection, type useSafeToSpend, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { spendingSummary } from './spendingSummary'

function Breakdown({
  rows,
  width,
  onEditBalance,
}: {
  rows: ReturnType<typeof spendingSummary>['rows']
  width: number
  onEditBalance: () => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const chevron = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevron, open)
  // AnimatedHeight needs the expanded height before layout. Stack the whole
  // column if either the font scale or a long COP value leaves little room.
  const body = typography.bodyMd
  const values = rows.map((row) => formatCOP(row.amount))
  const stacked = rows.some(
    (row, i) =>
      (row.label.length + values[i]!.length) * body.fontSize * 0.65 + spacing.md + 18 > width,
  )
  const rowHeight = stacked ? body.lineHeight * 2 + spacing.xxs : body.lineHeight
  const balanceHeight = Math.max(44, rowHeight)
  const height = 1 + balanceHeight + (rows.length - 1) * (rowHeight + spacing.sm) + spacing.md
  return (
    <>
      <Button
        title={open ? 'Ocultar desglose' : 'Ver desglose'}
        variant="ghost"
        size="sm"
        layout={{ minHeight: 44 }}
        rightIcon={
          <View ref={chevron} layout={{ width: 18, height: 18 }}>
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.primary }}
            />
          </View>
        }
        onPress={() => {
          if (!open) setMounted(true)
          setOpen(!open)
        }}
      />
      {mounted ? (
        <AnimatedHeight
          targetHeight={open ? height : 0}
          closing={!open}
          onSettled={() => {
            if (!open) setMounted(false)
          }}
        >
          <EnteringView>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <View layout={{ gap: spacing.sm, paddingBottom: spacing.md }}>
              {rows.map((row, index) => {
                const total = index === rows.length - 1
                const cells = (
                  <View
                    key={row.label}
                    layout={{
                      flexDirection: stacked ? 'column' : 'row',
                      alignItems: stacked ? 'stretch' : 'center',
                      justifyContent: 'space-between',
                      gap: stacked ? spacing.xxs : spacing.sm,
                      height: rowHeight,
                    }}
                  >
                    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                      <Text {...body} color={total ? colors.onSurface : colors.onSurfaceVariant}>
                        {row.label}
                      </Text>
                      {index === 0 ? (
                        <Icon
                          name="edit"
                          layout={{ width: 14, height: 14 }}
                          style={{ tintColor: colors.primary }}
                        />
                      ) : null}
                    </View>
                    <Text
                      {...body}
                      textAlign="end"
                      font={total ? fonts.tabularBold : fonts.tabularRegular}
                      color={colors.onSurface}
                    >
                      {values[index]}
                    </Text>
                  </View>
                )
                return index === 0 ? (
                  <FloatingPill
                    key={row.label}
                    surface={false}
                    layout={{
                      height: balanceHeight,
                      flexDirection: 'column',
                      alignItems: 'stretch',
                    }}
                    onPress={onEditBalance}
                    accessibilityLabel={`Saldo actual ${values[index]}. Ajustar saldo`}
                  >
                    {cells}
                  </FloatingPill>
                ) : (
                  cells
                )
              })}
            </View>
          </EnteringView>
        </AnimatedHeight>
      ) : null}
      {open ? <AssistantLink query="spend" /> : null}
    </>
  )
}

export function SpendingHero({
  safe,
  onEditBalance,
  onEditPayday,
}: {
  safe: ReturnType<typeof useSafeToSpend>
  onEditBalance: () => void
  onEditPayday: () => void
}) {
  const projection = useProjection()
  const todayISO = useTodayISO()
  const { colors, fonts, spacing, typography } = useTheme()
  const { supportsColumns, contentWidth, adaptive, usableHeight } = useAdaptiveLayout()
  const compact = adaptive && usableHeight < 320
  const width =
    (supportsColumns ? (contentWidth - spacing.pageMargin * 2 - spacing.lg) / 2 : contentWidth) -
    2 * (spacing.lg + spacing.xs)
  const summary = spendingSummary(safe)
  const balanceOnly = summary.payday === null
  const warning = balanceOnly ? safe.totalBalance < 0 : safe.status === 'short'
  const tone = warning ? colors.onWarningContainer : colors.primary
  const amount = formatCOP(summary.amount)
  const scale =
    [
      typography.displayXl,
      typography.displayLg,
      typography.displayLgMobile,
      typography.headlineLg,
      typography.titleLg,
    ].find((style) => style.fontSize * amount.length * 0.65 <= width) ?? typography.bodyMd
  const chartValues = useMemo(
    () =>
      balanceOnly || compact || warning
        ? []
        : projectedChartSeries(projection.points, todayISO, safe.nextPaydayISO),
    [balanceOnly, compact, warning, projection.points, todayISO, safe.nextPaydayISO],
  )
  const headline = (
    <>
      <View
        layout={{
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          gap: spacing.xs,
        }}
      >
        <Text
          {...typography.labelLg}
          textAlign="center"
          color={warning ? tone : colors.onSurfaceVariant}
        >
          {summary.label}
        </Text>
        {balanceOnly ? (
          <Icon name="edit" layout={{ width: 14, height: 14 }} style={{ tintColor: tone }} />
        ) : null}
      </View>
      <Text
        {...scale}
        font={fonts.tabularBold}
        color={warning ? tone : colors.onSurface}
        textAlign="center"
      >
        {amount}
      </Text>
    </>
  )
  return (
    <View layout={{ paddingVertical: compact ? spacing.xs : spacing.lg }}>
      {balanceOnly ? (
        <FloatingPill
          surface={false}
          layout={{
            height: undefined,
            minHeight: 44,
            flexDirection: 'column',
            alignItems: 'stretch',
            gap: spacing.xs,
          }}
          onPress={onEditBalance}
          accessibilityLabel={`Saldo actual ${amount}. Ajustar saldo`}
        >
          {headline}
        </FloatingPill>
      ) : (
        <View layout={{ gap: spacing.xs }}>{headline}</View>
      )}
      <FloatingPill
        surface={false}
        layout={{ height: undefined, minHeight: 44, gap: spacing.sm }}
        accessibilityLabel={
          summary.payday
            ? `${summary.payday}. Editar ingreso o días de pago`
            : 'Definir días de pago'
        }
        onPress={onEditPayday}
      >
        <Icon name="calendar" layout={{ width: 16, height: 16 }} style={{ tintColor: tone }} />
        <Text {...typography.labelLg} color={tone} layout={{ flexShrink: 1 }} textAlign="center">
          {summary.payday ?? 'Definir días de pago'}
        </Text>
        <Icon name="arrow" layout={{ width: 14, height: 14 }} style={{ tintColor: tone }} />
      </FloatingPill>
      {chartValues.length >= 3 ? (
        <View layout={{ height: 68 }}>
          <HeroChartBackground
            key={adaptive ? 'panel' : 'portrait'}
            width={adaptive && width > 0 ? width : undefined}
            values={chartValues}
            tone={safe.status === 'tight' ? colors.warning : tone}
            plotTop={spacing.sm}
            plotHeight={48}
          />
        </View>
      ) : null}
      {!balanceOnly ? (
        <Breakdown rows={summary.rows} width={width} onEditBalance={onEditBalance} />
      ) : null}
    </View>
  )
}
