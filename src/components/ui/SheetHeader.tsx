import { Text, useSafeAreaInsets, View, type ViewRef } from 'nitro-ui-renderer'
import type { ReactNode, Ref } from 'react'
import { Icon } from '../../assets/icons'
import { type LayoutProps, useTheme } from '../../theme/tokens'
import { Button } from './Button'

export interface SheetHeaderProps {
  title: string
  subtitle?: string
  onClose?: () => void
  closeLabel?: string
  showGrabber?: boolean
  respectSafeAreaTop?: boolean
  rightAction?: ReactNode
  layout?: LayoutProps
  ref?: Ref<ViewRef | null>
}

export function SheetHeader({
  title,
  subtitle,
  onClose,
  closeLabel = 'Cerrar',
  showGrabber = false,
  respectSafeAreaTop = true,
  rightAction,
  layout,
  ref,
}: SheetHeaderProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const topInset = respectSafeAreaTop ? insets.top : 0

  return (
    <View
      ref={ref}
      layout={{
        paddingTop: respectSafeAreaTop ? topInset + spacing.md : spacing.xs,
        paddingBottom: spacing.md,
        paddingHorizontal: spacing.lg,
        gap: spacing.sm,
        ...layout,
      }}
      style={{
        background: colors.background,
      }}
    >
      {showGrabber ? (
        <View
          layout={{
            alignSelf: 'center',
            width: 36,
            height: 4,
            marginBottom: spacing.xs,
          }}
          style={{
            background: colors.outlineVariant,
            cornerRadius: radii.full,
          }}
        />
      ) : null}

      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
        }}
      >
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            fontWeight={typography.headlineMd.fontWeight}
            numberOfLines={2}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={2}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        {rightAction ??
          (onClose ? (
            <Button
              variant="icon"
              accessibilityLabel={closeLabel}
              accessibilityIdentifier="sheet-close"
              layout={{ width: 38, height: 38 }}
              leftIcon={
                <Icon
                  name="close"
                  resizeMode="contain"
                  layout={{ width: 16, height: 16 }}
                  style={{ tintColor: colors.onSurface }}
                />
              }
              onPress={onClose}
            />
          ) : null)}
      </View>

      <View
        layout={{
          height: 1,
          marginTop: spacing.xs,
          marginHorizontal: -spacing.lg,
        }}
        style={{
          background: colors.outlineVariant,
        }}
      />
    </View>
  )
}
