import { Text, useSafeAreaInsets, View, type ViewRef } from 'nitro-ui-renderer'
import type { ReactNode, Ref } from 'react'
import { Icon } from '../../assets/icons'
import { type LayoutProps, useTheme } from '../../theme/tokens'
import { Button } from './Button'

type SheetActionProps = { label: string; onPress: () => void }

function SheetNavigationButton({ label, onPress, back }: SheetActionProps & { back: boolean }) {
  const { colors } = useTheme()
  const size = back ? 22 : 20
  return (
    <Button
      variant="ghost"
      accessibilityLabel={label}
      accessibilityIdentifier={back ? undefined : 'sheet-close'}
      layout={{ width: 44, height: 44, paddingHorizontal: 0 }}
      leftIcon={
        <Icon
          name={back ? 'arrow' : 'close'}
          layout={{ width: size, height: size }}
          resizeMode="contain"
          style={{ rotate: back ? 180 : 0, tintColor: colors.onSurface }}
        />
      }
      onPress={onPress}
    />
  )
}

export function SheetBackButton(props: SheetActionProps) {
  return <SheetNavigationButton {...props} back />
}

export interface SheetHeaderProps {
  title: string
  subtitle?: string
  onClose?: () => void
  closeLabel?: string
  showGrabber?: boolean
  respectSafeAreaTop?: boolean
  rightAction?: ReactNode
  leftAction?: ReactNode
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
  leftAction,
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
        paddingBottom: spacing.xs,
        paddingHorizontal: spacing.lg,
        gap: spacing.sm,
        ...layout,
      }}
      style={{
        background: colors.surfaceContainerLowest,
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
        <View layout={{ width: 44, height: 44 }}>
          {leftAction ??
            (onClose ? (
              <SheetNavigationButton label={closeLabel} onPress={onClose} back={false} />
            ) : null)}
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            textAlign="center"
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
              textAlign="center"
              numberOfLines={2}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        <View layout={{ width: 44, height: 44 }}>{rightAction}</View>
      </View>
    </View>
  )
}
