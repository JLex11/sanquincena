import { Text, View } from 'nitro-ui-renderer'
import {
  type LayoutProps,
  type ResolvedColorScheme,
  radii,
  spacing,
  type ThemeTokens,
  useTheme,
  type ViewStyleProps,
} from '../../theme/tokens'

export type BadgeTone = 'neutral' | 'primary' | 'positive' | 'warning' | 'error'
export type BadgeSize = 'sm' | 'md'

export interface BadgeProps {
  label: string
  tone?: BadgeTone
  size?: BadgeSize
  tabular?: boolean
  layout?: LayoutProps
  style?: ViewStyleProps
  /** Pre-resolved theme tokens to skip subscribing to color scheme inside recycled list rows. */
  tokens?: ThemeTokens
}

const DEFAULT_BADGE_LAYOUT: Record<BadgeSize, LayoutProps> = {
  sm: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  md: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
}

const mergedLayoutCache: Record<BadgeSize, WeakMap<LayoutProps, LayoutProps>> = {
  sm: new WeakMap(),
  md: new WeakMap(),
}

function resolveBadgeLayout(size: BadgeSize, layout?: LayoutProps): LayoutProps {
  const base = DEFAULT_BADGE_LAYOUT[size]
  if (!layout) return base
  const cache = mergedLayoutCache[size]
  let merged = cache.get(layout)
  if (!merged) {
    merged = { ...base, ...layout }
    cache.set(layout, merged)
  }
  return merged
}

const badgeStyleCache = new Map<string, ViewStyleProps>()

function getCachedBadgeStyle(
  scheme: ResolvedColorScheme,
  tone: BadgeTone,
  background: string,
): ViewStyleProps {
  const key = `${scheme}:${tone}:${background}`
  const cached = badgeStyleCache.get(key)
  if (cached) return cached
  const next: ViewStyleProps = {
    background,
    cornerRadius: radii.sm,
  }
  badgeStyleCache.set(key, next)
  return next
}

function BadgeContent({
  label,
  tone = 'neutral',
  size = 'sm',
  tabular = false,
  layout,
  style,
  tokens,
}: BadgeProps & { tokens: ThemeTokens }) {
  const { scheme, colors, radii: themeRadii, typography, fonts } = tokens

  let background = colors.surfaceContainer
  let textColor = colors.onSurfaceVariant

  switch (tone) {
    case 'primary':
      background = colors.primaryContainer
      textColor = colors.onPrimaryContainer
      break
    case 'positive':
      background = colors.positiveContainer
      textColor = colors.onPositiveContainer
      break
    case 'warning':
      background = colors.warningContainer
      textColor = colors.onWarningContainer
      break
    case 'error':
      background = colors.errorContainer
      textColor = colors.onErrorContainer
      break
    default:
      background = colors.surfaceContainer
      textColor = colors.onSurfaceVariant
      break
  }

  const textScale = size === 'sm' ? typography.labelSm : typography.labelMd
  const resolvedLayout = resolveBadgeLayout(size, layout)
  const resolvedStyle = style
    ? { background, cornerRadius: themeRadii.sm, ...style }
    : getCachedBadgeStyle(scheme, tone, background)

  return (
    <View layout={resolvedLayout} style={resolvedStyle}>
      {tabular ? (
        <Text
          color={textColor}
          font={fonts.tabularBold}
          fontSize={textScale.fontSize}
          lineHeight={textScale.lineHeight}
          numberOfLines={1}
        >
          {label}
        </Text>
      ) : (
        <Text
          color={textColor}
          fontSize={textScale.fontSize}
          lineHeight={textScale.lineHeight}
          fontWeight={textScale.fontWeight}
          numberOfLines={1}
        >
          {label}
        </Text>
      )}
    </View>
  )
}

function ThemedBadge(props: BadgeProps) {
  const tokens = useTheme()
  return <BadgeContent {...props} tokens={tokens} />
}

export function Badge({ tokens, ...rest }: BadgeProps) {
  if (tokens) {
    return <BadgeContent {...rest} tokens={tokens} />
  }
  return <ThemedBadge {...rest} />
}
