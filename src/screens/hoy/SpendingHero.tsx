import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Children, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import { ShareBar } from '../../components/ShareBar'
import {
  AnimatedHeight,
  Button,
  EnteringView,
  FloatingPill,
  ProgressBar,
  useDisclosureChevron,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { MagdalenaHero } from '../../components/ui/Magdalena'
import { SHARE_BAR_HEIGHT } from '../../components/ui/sidebarGesture'
import { useAmountTransition } from '../../components/ui/useAmountTransition'
import { formatCOP } from '../../domain/format'
import { hapticSelection } from '../../native/haptics'
import type { useSafeToSpend } from '../../state/financialSelectors'
import { useProfileRegistry } from '../../state/ProfileStore'
import { useTheme } from '../../theme/tokens'
import { colchonDisponibleColor, colchonDisponibleSegments } from './colchonDisponibleModel'
import { type PaymentChart, PaymentHistogram } from './PaymentHistogram'
import { spendingSummary } from './spendingSummary'

function Breakdown({
  daily,
  rows,
  children,
  width,
  open,
  onOpenChange,
  onEditBalance,
}: {
  daily?: ReactNode
  rows: ReturnType<typeof spendingSummary>['rows']
  children?: ReactNode
  width: number
  open: boolean
  onOpenChange: (next: boolean) => void
  onEditBalance: () => void
}) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const [mounted, setMounted] = useState(open)
  const [selectedSegment, setSelectedSegment] = useState<string | undefined>(undefined)
  const chevron = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevron, open)
  useEffect(() => {
    if (open) setMounted(true)
  }, [open])
  const header = (
    <View
      layout={
        daily
          ? {
              flexDirection: 'row',
              alignItems: 'center',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
            }
          : {}
      }
    >
      {daily}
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
        onPress={() => onOpenChange(!open)}
      />
    </View>
  )
  if (!mounted && !open) return <>{header}</>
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
  const segments = colchonDisponibleSegments(rows)
  const segmentByRow = new Map((segments ?? []).map((segment) => [segment.rowIndex, segment]))
  // A stale selection (its row left the breakdown) falls back to the total.
  const selected = segments?.some((segment) => segment.id === selectedSegment)
    ? selectedSegment
    : undefined
  const selectSegment = (next: string | undefined) => {
    if ((next ?? undefined) === (selectedSegment ?? undefined)) return
    hapticSelection()
    setSelectedSegment(next)
  }
  // Pocket warnings have a two-line title and subtitle at most. Animate the
  // entire disclosure under one cap so the rows and link never jump in or out.
  const pocketHeight =
    2 * spacing.md +
    Math.max(44, 2 * typography.titleMd.lineHeight + spacing.xxs + 2 * typography.bodySm.lineHeight)
  const linkHeight = Math.max(44, typography.labelMd.lineHeight + 2 * spacing.sm)
  const height =
    1 +
    balanceHeight +
    (rows.length - 1) * (rowHeight + spacing.sm) +
    (segments ? SHARE_BAR_HEIGHT + spacing.sm : 0) +
    spacing.md +
    Children.count(children) * pocketHeight +
    linkHeight
  return (
    <>
      {header}
      <AnimatedHeight
        targetHeight={open ? height : 0}
        fitContent
        closing={!open}
        onSettled={() => {
          if (!open) {
            setSelectedSegment(undefined)
            setMounted(false)
          }
        }}
      >
        <EnteringView>
          <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
          <View layout={{ gap: spacing.sm, paddingBottom: spacing.md }}>
            {rows.map((row, index) => {
              const total = index === rows.length - 1
              const segment = segmentByRow.get(index)
              const highlighted = segment !== undefined && segment.id === selected
              const dimmed =
                selected !== undefined && segment !== undefined && segment.id !== selected
              const cells = (
                <View
                  key={row.id}
                  style={dimmed ? { opacity: 0.48 } : undefined}
                  layout={{
                    flexDirection: stacked ? 'column' : 'row',
                    alignItems: stacked ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    gap: stacked ? spacing.xxs : spacing.sm,
                    height: rowHeight,
                  }}
                >
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                    {segment ? (
                      <View
                        layout={{ width: spacing.sm, height: spacing.sm }}
                        style={{
                          background: colchonDisponibleColor(colors, segment.id),
                          cornerRadius: radii.full,
                        }}
                      />
                    ) : null}
                    <Text
                      {...body}
                      color={total || highlighted ? colors.onSurface : colors.onSurfaceVariant}
                    >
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
                  key={row.id}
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
            {segments ? (
              <ShareBar
                idPrefix="hoy-colchon"
                segments={segments.map((item) => ({
                  id: item.id,
                  balance: item.balance,
                  color: colchonDisponibleColor(colors, item.id),
                  label: `${item.label}, ${formatCOP(item.balance)}`,
                }))}
                selectedId={selected}
                onSelect={selectSegment}
              />
            ) : null}
          </View>
          {children}
          <AssistantLink query="spend" />
        </EnteringView>
      </AnimatedHeight>
    </>
  )
}

export function SpendingHero({
  scenic,
  top,
  onExpense,
  safe,
  chart,
  pocketReview,
  breakdownOpen,
  onBreakdownOpenChange,
  onEditBalance,
  onEditPayday,
}: {
  scenic: boolean
  top: number
  onExpense: () => void
  safe: ReturnType<typeof useSafeToSpend>
  chart?: PaymentChart
  pocketReview?: ReactNode
  breakdownOpen?: boolean
  onBreakdownOpenChange?: (open: boolean) => void
  onEditBalance: () => void
  onEditPayday: () => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const { isBusiness } = useProfileRegistry()
  const [localOpen, setLocalOpen] = useState(false)
  const open = breakdownOpen ?? localOpen
  const setOpen = onBreakdownOpenChange ?? setLocalOpen
  const amountRef = useRef<ViewRef | null>(null)
  const { supportsColumns, contentWidth, adaptive, usableHeight } = useAdaptiveLayout()
  const compact = adaptive && usableHeight < 320
  const width =
    (supportsColumns ? (contentWidth - spacing.pageMargin * 2 - spacing.lg) / 2 : contentWidth) -
    2 * (spacing.lg + spacing.xs)
  const summary = useMemo(() => spendingSummary(safe, { isBusiness }), [safe, isBusiness])
  useAmountTransition(amountRef, summary.amount)
  const balanceOnly = summary.payday === null
  const warning = balanceOnly ? safe.totalBalance < 0 : safe.status === 'short'
  const warnHeadline = warning || summary.overDailyBudget
  const tone = warning ? colors.onWarningContainer : scenic ? colors.onSurface : colors.primary
  const headlineTone = warnHeadline ? colors.onWarningContainer : colors.primary
  const amount = formatCOP(summary.amount)
  const scale =
    [
      typography.displayXl,
      typography.displayLg,
      typography.displayLgMobile,
      typography.headlineLg,
      typography.titleLg,
    ].find((style) => style.fontSize * amount.length * 0.65 <= width) ?? typography.bodyMd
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
          color={warnHeadline ? headlineTone : scenic ? colors.onSurface : colors.onSurfaceVariant}
        >
          {pocketReview && !warning && !balanceOnly
            ? summary.overDailyBudget
              ? isBusiness
                ? 'Salidas altas hoy'
                : 'Te pasaste hoy'
              : isBusiness
                ? 'Caja libre entre cuentas'
                : 'Disponible hoy entre cuentas'
            : summary.label}
        </Text>
        {balanceOnly ? (
          <Icon name="edit" layout={{ width: 14, height: 14 }} style={{ tintColor: tone }} />
        ) : null}
      </View>
      <View ref={amountRef} layout={{ alignItems: 'center' }}>
        <Text
          {...scale}
          font={fonts.tabularBold}
          color={warnHeadline ? headlineTone : colors.onSurface}
          textAlign="center"
        >
          {amount}
        </Text>
      </View>
      {summary.dailyNote &&
      !(scenic && !isBusiness && !warnHeadline && safe.daysUntilNextPayday > 1) ? (
        <Text
          {...typography.bodySm}
          color={summary.overDailyBudget ? colors.onWarningContainer : colors.onSurfaceVariant}
          textAlign="center"
          numberOfLines={2}
        >
          {summary.dailyNote}
        </Text>
      ) : null}
    </>
  )
  const inlinePayday = !scenic && chart?.model.days.at(-1)?.payday
  const daily =
    scenic &&
    !balanceOnly &&
    !isBusiness &&
    !warnHeadline &&
    safe.dailyBase > 0 &&
    safe.daysUntilNextPayday > 1
  const inset = scenic ? spacing.lg + spacing.xs : 0
  const payday = (
    <FloatingPill
      surface={false}
      layout={{ height: undefined, minHeight: 44, gap: spacing.sm, flexShrink: 1 }}
      accessibilityLabel={
        summary.payday ? `${summary.payday}. Editar ingreso o días de pago` : 'Definir días de pago'
      }
      onPress={onEditPayday}
    >
      <Icon name="calendar" layout={{ width: 16, height: 16 }} style={{ tintColor: tone }} />
      <Text {...typography.labelLg} color={tone} layout={{ flexShrink: 1 }} textAlign="center">
        {summary.payday ?? 'Definir días de pago'}
      </Text>
      <Icon name="arrow" layout={{ width: 14, height: 14 }} style={{ tintColor: tone }} />
    </FloatingPill>
  )
  return (
    <>
      <MagdalenaHero tab="hoy" enabled={scenic}>
        <View
          layout={{
            paddingHorizontal: inset,
            paddingTop: scenic ? top : compact ? spacing.xs : spacing.lg,
            paddingBottom: scenic ? 0 : compact ? spacing.xs : spacing.lg,
          }}
        >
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
          {!inlinePayday ? payday : null}
        </View>
      </MagdalenaHero>
      <View layout={{ paddingHorizontal: inset }}>
        {!balanceOnly ? (
          <Breakdown
            daily={
              daily ? (
                <Text {...typography.bodySm} color={colors.onSurface} layout={{ flexShrink: 1 }}>
                  Gastaste {formatCOP(safe.spentToday)} de {formatCOP(safe.dailyBase)}
                </Text>
              ) : undefined
            }
            rows={summary.rows}
            width={width}
            open={open}
            onOpenChange={setOpen}
            onEditBalance={onEditBalance}
          >
            {pocketReview}
          </Breakdown>
        ) : null}
        {daily ? <ProgressBar value={safe.spentToday / safe.dailyBase} tone="primary" /> : null}
        {scenic && !isBusiness && !warnHeadline ? (
          <View layout={{ paddingTop: spacing.md, paddingBottom: spacing.sm }}>
            <Button
              title="Registrar gasto"
              fullWidth
              onPress={onExpense}
              leftIcon={
                <Icon
                  name="shoppingBag"
                  layout={{ width: 20, height: 20 }}
                  style={{ tintColor: colors.onPrimary }}
                />
              }
            />
          </View>
        ) : null}
        {chart ? <PaymentHistogram {...chart} payday={inlinePayday ? payday : undefined} /> : null}
      </View>
    </>
  )
}
