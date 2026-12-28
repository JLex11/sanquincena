import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Badge, Card } from '../../../../components/ui'
import type { QueryScope } from '../../../../domain/chat/query/types'
import type { Pocket } from '../../../../domain/types'
import { FinancialStateContext } from '../../../../state/financialSelectors'
import { type ThemePalette, useTheme } from '../../../../theme/tokens'
import { pocketColor } from '../../../movements/pocketColor'
import { scopeBadgeTone, scopeLabel, shareBarWidth } from './answerLabels'

export interface ScopeBadgeProps {
  scope?: QueryScope
}

export function ScopeBadge({ scope }: ScopeBadgeProps) {
  const label = scopeLabel(scope)
  const tone = scopeBadgeTone(scope)
  if (!label || !tone) return null
  return <Badge label={label} tone={tone} layout={{ flexShrink: 0 }} />
}

export function AnswerDivider() {
  const { colors } = useTheme()
  return <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
}

export const AnswerSectionContext = createContext(false)

/** Sections share the outer surface, keeping each answer's own heading and accessibility ref. */
export function AnswerFrame({
  title,
  trailing,
  leading,
  headerRef,
  children,
}: {
  title: string
  trailing?: ReactNode
  leading?: ReactNode
  headerRef?: RefObject<ViewRef | null>
  children: ReactNode
}) {
  const { colors, spacing, typography } = useTheme()
  const section = useContext(AnswerSectionContext)
  return (
    <View layout={{ gap: section ? spacing.md : spacing.sm }}>
      <View
        ref={headerRef}
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingHorizontal: section ? 0 : spacing.xxs,
        }}
      >
        {section ? null : leading}
        <Text
          {...(section ? typography.titleMd : typography.titleLg)}
          color={colors.onSurface}
          numberOfLines={2}
          layout={{ flex: 1, flexShrink: 1 }}
        >
          {title}
        </Text>
        {trailing}
      </View>
      {section ? (
        children
      ) : (
        <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
          {children}
        </Card>
      )}
    </View>
  )
}

export type AnswerAmountTone = 'default' | 'positive' | 'negative'

export function AnswerAmount({
  label,
  negative = false,
  tone,
}: {
  label: string
  negative?: boolean
  tone?: AnswerAmountTone
}) {
  const { colors, fonts, typography, fontScale } = useTheme()
  const length = label.length * fontScale
  const size =
    length > 16
      ? typography.titleLg
      : length > 12
        ? typography.headlineLg
        : typography.displayLgMobile
  const resolvedTone: AnswerAmountTone = tone ?? (negative ? 'negative' : 'default')
  const color =
    resolvedTone === 'negative'
      ? colors.error
      : resolvedTone === 'positive'
        ? colors.primary
        : colors.onSurface
  return (
    <Text
      {...size}
      font={fonts.tabularBold}
      color={color}
      numberOfLines={1}
      layout={{ flexShrink: 0 }}
    >
      {label}
    </Text>
  )
}

/** Ordered categorical palette for stacked distribution bars and dot legends. */
export function answerSharePalette(colors: ThemePalette): readonly string[] {
  return [colors.primary, colors.warning, colors.tertiary, colors.outline, colors.secondary]
}

/** Pockets for identity colors; empty when no store provider wraps the tree (tests, previews). */
export function useBalancePockets(): readonly Pocket[] {
  const state = useContext(FinancialStateContext)
  return state?.pockets ?? []
}

/**
 * Color of one balance row: rows backed by a pocket reuse that pocket's
 * identity color (the one the pocket carousel, Mi moto and the transfer form
 * already use); unmatched rows fall back to the positional share palette.
 */
export function balanceRowColor({
  colors,
  pockets,
  row,
  index,
  palette,
}: {
  colors: ThemePalette
  pockets: readonly Pocket[]
  row: { id?: string; label: string }
  index: number
  palette: readonly string[]
}): string {
  const key = row.id ?? row.label
  const pocket =
    pockets.find((item) => item.id === key) ?? pockets.find((item) => item.name === key)
  if (pocket) return pocketColor(colors, pockets, pocket.id)
  return palette[index % palette.length]
}

export interface StackedShareSegment {
  key: string
  /** Ratio between 0 and 1. Zero or invalid segments are skipped. */
  share: number
  color: string
}

function AnimatedShareSegment({
  share,
  height,
  color,
  dimmed,
}: {
  share: number
  height: number
  color: string
  dimmed: boolean
}) {
  const { motion, reducedMotion } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)
  const mountedRef = useRef(false)
  const targetOpacity = dimmed ? 0.35 : 1

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (!mountedRef.current || reducedMotion) {
      mountedRef.current = true
      view.opacity = targetOpacity
      return
    }
    view
      .animate(motion.stateChange, motion.curve, () => {
        view.opacity = targetOpacity
      })
      .startAnimation()
  }, [motion.curve, motion.stateChange, reducedMotion, targetOpacity])

  return (
    <View
      ref={viewRef}
      layout={{ width: shareBarWidth(share), height }}
      style={{ background: color }}
    />
  )
}

/** Contiguous rounded bar used for balance and spending distributions. */
export function StackedShareBar({
  segments,
  height = 12,
  selectedKey,
}: {
  segments: readonly StackedShareSegment[]
  height?: number
  selectedKey?: string
}) {
  const { colors, radii } = useTheme()
  const visible = segments.filter((segment) => Number.isFinite(segment.share) && segment.share > 0)
  if (visible.length === 0) return null
  return (
    <View
      layout={{ flexDirection: 'row', height, overflow: 'hidden', width: '100%' }}
      style={{ background: colors.surfaceContainerHigh, cornerRadius: radii.full }}
    >
      {visible.map((segment) => (
        <AnimatedShareSegment
          key={segment.key}
          share={segment.share}
          height={height}
          color={segment.color}
          dimmed={selectedKey !== undefined && segment.key !== selectedKey}
        />
      ))}
    </View>
  )
}

function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

/** Single rounded progress bar on a subtle neutral track. */
export function HorizontalBar({
  ratio,
  color,
  height = 10,
}: {
  ratio: number
  color: string
  height?: number
}) {
  const { colors, radii, motion, reducedMotion } = useTheme()
  const safeRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0
  const [display, setDisplay] = useState(safeRatio)
  const displayRef = useRef(safeRatio)
  const frameRef = useRef<number | null>(null)
  const mountedRef = useRef(false)

  useLayoutEffect(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    if (!mountedRef.current || reducedMotion) {
      mountedRef.current = true
      displayRef.current = safeRatio
      setDisplay(safeRatio)
      return
    }
    const from = displayRef.current
    if (Math.abs(safeRatio - from) < 0.0005) {
      if (from !== safeRatio) {
        displayRef.current = safeRatio
        setDisplay(safeRatio)
      }
      return
    }
    const durationMs = Math.max(1, motion.stateChange * 1000)
    const start = Date.now()
    const step = () => {
      const progress = Math.min(1, (Date.now() - start) / durationMs)
      const next = from + (safeRatio - from) * easeOutCubic(progress)
      displayRef.current = next
      setDisplay(next)
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(step)
      } else {
        frameRef.current = null
        displayRef.current = safeRatio
        setDisplay(safeRatio)
      }
    }
    frameRef.current = requestAnimationFrame(step)
  }, [motion.stateChange, reducedMotion, safeRatio])

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [])

  return (
    <View
      layout={{ width: '100%', height, overflow: 'hidden' }}
      style={{ background: colors.surfaceContainerHigh, cornerRadius: radii.full }}
    >
      <View
        layout={{ width: shareBarWidth(display), height }}
        style={{ background: color, cornerRadius: radii.full }}
      />
    </View>
  )
}

/** Small circular legend marker paired with a row label. */
export function ShareDot({ color, size = 8 }: { color: string; size?: number }) {
  const { radii } = useTheme()
  return (
    <View
      layout={{ width: size, height: size, flexShrink: 0 }}
      style={{ background: color, cornerRadius: radii.full }}
    />
  )
}

/** Label-over-value KPI cell used in clean two-column grids inside answer cards. */
export function MetricGridCell({
  label,
  value,
  tone = 'default',
  tabular = true,
  caption,
}: {
  label: string
  value: string
  tone?: AnswerAmountTone
  tabular?: boolean
  caption?: string
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const valueColor =
    tone === 'negative' ? colors.error : tone === 'positive' ? colors.primary : colors.onSurface
  return (
    <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={typography.labelMd.fontWeight}
        numberOfLines={2}
      >
        {label}
      </Text>
      <Text
        color={valueColor}
        font={tabular ? fonts.tabularBold : undefined}
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        fontWeight={tabular ? undefined : typography.titleLg.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 0 }}
      >
        {value}
      </Text>
      {caption ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
          numberOfLines={1}
        >
          {caption}
        </Text>
      ) : null}
    </View>
  )
}

/** Hairline-separated footer row holding compact follow-up chips and ghost actions. */
export function AnswerFooter({ children }: { children: ReactNode }) {
  const { spacing } = useTheme()
  return (
    <View layout={{ gap: spacing.sm }}>
      <AnswerDivider />
      <View
        layout={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: spacing.sm,
        }}
      >
        {children}
      </View>
    </View>
  )
}

export interface MetaChipProps {
  /** Short passive fact (date, count, quota, totals). Keep it to one short line. */
  label: string
  /** Optional 8dp status dot before the label; the label still carries the meaning. */
  dotColor?: string
  /** Amount-bearing chips use tabular figures so digits do not reflow. */
  tabular?: boolean
}

/**
 * Passive meta pill for short extra facts inside an answer.
 * Not pressable and without its own accessibility role: it is visual
 * compression only, and the surrounding summary already announces the data.
 */
export function MetaChip({ label, dotColor, tabular = false }: MetaChipProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        alignSelf: 'flex-start',
        flexShrink: 1,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
      }}
      style={{ background: colors.surfaceContainerLow, cornerRadius: radii.full }}
    >
      {dotColor ? <ShareDot color={dotColor} size={spacing.sm} /> : null}
      <Text
        color={colors.onSurfaceVariant}
        font={tabular ? fonts.tabularBold : undefined}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={tabular ? undefined : typography.labelMd.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 1 }}
      >
        {label}
      </Text>
    </View>
  )
}
