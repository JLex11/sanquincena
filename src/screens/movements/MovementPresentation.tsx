import { Text, useSafeAreaInsets, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useRef } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import {
  FloatingBackButton,
  FloatingHeader,
  type FloatingHeaderActions,
  type FloatingHeaderSearch,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ConnectedSurface, IconTile } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { useTheme } from '../../theme/tokens'

export function MovementPage({
  title,
  onBack,
  standalone = false,
  hero,
  headerActions,
  headerSearch,
  children,
}: {
  title: string
  onBack: () => void
  standalone?: boolean
  hero?: ReactNode
  headerActions?: FloatingHeaderActions
  headerSearch?: FloatingHeaderSearch
  children: ReactNode
}) {
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)
  const { colors, spacing } = useTheme()
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const bottom = getFloatingBottomContentOffset(insets.bottom, layout.adaptive)
  // Beside a collection the available width belongs to two panes, not just this detail.
  const split = Boolean(hero) && layout.supportsColumns && (standalone || !layout.supportsTwoPanes)
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <AdaptiveScrollColumns
        contentRef={contentRef}
        split={split}
        top={top}
        bottom={bottom}
        onScroll={header.onScroll}
        first={
          <View
            layout={{
              paddingTop: split ? spacing.lg : top,
              paddingHorizontal: spacing.pageMargin,
              paddingBottom: spacing.xl,
              gap: spacing.lg,
            }}
            style={{
              background: colors.primaryContainer,
              ...(split ? { cornerRadius: spacing.lg } : {}),
            }}
          >
            {hero}
          </View>
        }
        second={
          <ConnectedSurface detached={split} backdropColor={colors.primaryContainer}>
            {children}
          </ConnectedSurface>
        }
      />
      <FloatingHeader
        title={title}
        scroll={header}
        blurSourceRef={contentRef}
        showSidebarButton={false}
        leftContent={<FloatingBackButton label="Volver" onPress={onBack} />}
        actions={headerActions}
        search={headerSearch}
      />
    </View>
  )
}

export function MovementAmount({
  label,
  icon,
  amount,
  color,
  description,
}: {
  label: string
  icon?: IconName
  amount: string
  color: string
  description?: string
}) {
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const length = amount.length * fontScale
  const size =
    length > 15
      ? typography.headlineLg
      : length > 12
        ? typography.displayLgMobile
        : typography.displayLg
  return (
    <View layout={{ alignItems: 'center', gap: spacing.xs }}>
      <View layout={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        {icon ? (
          <Icon
            name={icon}
            layout={{ width: 20, height: 20 }}
            resizeMode="contain"
            style={{ tintColor: colors.primary }}
          />
        ) : null}
        <Text
          {...(icon ? typography.titleMd : typography.bodyMd)}
          layout={{ flexShrink: 1 }}
          textAlign="center"
          color={icon ? colors.onSurface : colors.onSurfaceVariant}
        >
          {label}
        </Text>
      </View>
      <Text
        layout={{ alignSelf: 'stretch' }}
        textAlign="center"
        color={color}
        font={fonts.tabularBold}
        fontSize={size.fontSize}
        lineHeight={size.lineHeight}
      >
        {amount}
      </Text>
      {description ? (
        <Text {...typography.bodyMd} textAlign="center" color={colors.onSurfaceVariant}>
          {description}
        </Text>
      ) : null}
    </View>
  )
}

export function MovementHeading({ title }: { title: string }) {
  const { colors, typography, spacing } = useTheme()
  return (
    <Text {...typography.headlineMd} color={colors.onSurface} layout={{ marginBottom: spacing.sm }}>
      {title}
    </Text>
  )
}

export interface DetailRowProps {
  label: string
  icon?: IconName
  value: string
  tabular?: boolean
}

export function DetailRow({ label, icon, value, tabular }: DetailRowProps) {
  const { colors, spacing, fonts, typography } = useTheme()
  return (
    <View layout={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', minHeight: 44 }}>
      <Icon
        name={icon ?? (tabular ? 'loan' : 'calendar')}
        layout={{ width: 18, height: 18 }}
        style={{ tintColor: colors.onSurfaceVariant }}
        resizeMode="contain"
      />
      <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
        {label}
      </Text>
      <Text
        {...typography.labelLg}
        color={colors.onSurface}
        textAlign="end"
        font={tabular ? fonts.tabularBold : undefined}
        layout={{ maxWidth: '55%' }}
      >
        {value}
      </Text>
    </View>
  )
}

export function MovementRow({
  icon,
  title,
  subtitle,
  amount,
  value,
  onPress,
  disabled = false,
}: {
  icon: IconName
  title: string
  subtitle?: string
  amount?: string
  value?: string
  onPress?: () => void
  disabled?: boolean
}) {
  const { colors, typography, spacing, fonts, fontScale } = useTheme()
  const stacked = amount && (fontScale > 1.2 || amount.length * fontScale > 12)
  const interactive = Boolean(onPress) && !disabled
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: interactive,
    onPress: () => onPress?.(),
  })
  useAccessibility(
    viewRef,
    onPress ? [title, subtitle, amount, value].filter(Boolean).join(', ') : undefined,
    'button',
    interactive,
    false,
    () => {
      if (interactive) onPress?.()
    },
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={interactive}
      layout={{
        flexDirection: 'row',
        gap: spacing.md,
        alignItems: 'center',
        paddingVertical: spacing.sm,
      }}
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <IconTile icon={icon} />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleMd} color={colors.onSurface}>
          {title}
        </Text>
        {subtitle ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {subtitle}
          </Text>
        ) : null}
        {stacked ? (
          <Text {...typography.titleMd} font={fonts.tabularBold} color={colors.onSurface}>
            {amount}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text
          {...typography.labelLg}
          color={colors.onSurface}
          textAlign="end"
          layout={{ maxWidth: '48%' }}
        >
          {value}
        </Text>
      ) : null}
      {amount && !stacked ? (
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          textAlign="end"
          layout={{ maxWidth: '48%' }}
        >
          {amount}
        </Text>
      ) : null}
      {onPress ? (
        <Icon
          name="arrow"
          layout={{ width: 16, height: 16 }}
          resizeMode="contain"
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      ) : null}
    </View>
  )
}
