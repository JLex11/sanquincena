import { Text, View } from 'nitro-ui-renderer'
import { type ReactNode, useRef } from 'react'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
  type ViewStyleProps,
} from '../../theme/tokens'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'subtle'
  | 'tonal'
  | 'destructive'
  | 'destructiveGhost'
  | 'ghost'
  | 'icon'

export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps {
  title?: string
  accessibilityLabel?: string
  accessibilityIdentifier?: string
  onPress: () => void
  variant?: ButtonVariant
  size?: ButtonSize
  disabled?: boolean
  leftIcon?: ReactNode
  rightIcon?: ReactNode
  fullWidth?: boolean
  layout?: LayoutProps
  style?: ViewStyleProps
}

export function Button({
  title,
  accessibilityLabel,
  accessibilityIdentifier,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  leftIcon,
  rightIcon,
  fullWidth = false,
  layout,
  style,
}: ButtonProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const onPressRef = useRef(onPress)
  const disabledRef = useRef(disabled)
  onPressRef.current = onPress
  disabledRef.current = disabled
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: !disabled,
    onPress: () => onPressRef.current(),
    pressedScale: 0.96,
  })
  useAccessibility(
    viewRef,
    accessibilityLabel ?? title,
    'button',
    !disabled,
    false,
    () => {
      if (!disabledRef.current) onPressRef.current()
    },
    accessibilityIdentifier,
  )

  let background: string | undefined = colors.primary
  let textColor = colors.onPrimary
  let borderWidth = 0
  let borderColor: string | undefined

  switch (variant) {
    case 'primary':
      background = colors.primary
      textColor = colors.onPrimary
      break
    case 'secondary':
      background = colors.surface
      textColor = colors.onSurface
      borderWidth = 1
      borderColor = colors.outlineVariant
      break
    case 'subtle':
      background = colors.surfaceContainer
      textColor = colors.onSurface
      borderWidth = 1
      borderColor = colors.outlineVariant
      break
    case 'tonal':
      background = colors.primaryContainer
      textColor = colors.onPrimaryContainer
      break
    case 'destructive':
      background = colors.surfaceContainer
      textColor = colors.error
      borderWidth = 1
      borderColor = colors.outlineVariant
      break
    case 'destructiveGhost':
      background = undefined
      textColor = colors.error
      break
    case 'ghost':
      background = undefined
      textColor = colors.primary
      break
    case 'icon':
      background = colors.surfaceContainer
      textColor = colors.onSurface
      borderWidth = 1
      borderColor = colors.outlineVariant
      break
  }

  const sizeLayout: LayoutProps =
    variant === 'icon'
      ? {
          width: 44,
          height: 44,
          paddingHorizontal: 0,
          paddingVertical: 0,
        }
      : size === 'sm'
        ? {
            minHeight: 44,
            paddingHorizontal: spacing.md,
            paddingVertical: 6,
          }
        : size === 'lg'
          ? {
              minHeight: 48,
              paddingHorizontal: spacing.xl,
              paddingVertical: spacing.md,
            }
          : {
              minHeight: 44,
              paddingHorizontal: spacing.lg,
              paddingVertical: 10,
            }

  const textScale = size === 'sm' ? typography.labelMd : typography.labelLg

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={!disabled}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: title !== undefined && title !== '' ? spacing.sm : 0,
        ...(fullWidth ? { width: '100%' } : {}),
        ...(borderWidth > 0 ? hairlineBorderLayout(borderWidth) : {}),
        ...sizeLayout,
        ...layout,
      }}
      style={{
        cornerRadius: radii.full,
        opacity: disabled ? 0.45 : 1,
        ...(background !== undefined ? { background } : {}),
        ...(borderColor !== undefined ? hairlineBorderStyle(colors, borderColor) : {}),
        ...style,
      }}
    >
      {leftIcon}
      {title !== undefined && title !== '' ? (
        <Text
          color={textColor}
          fontSize={textScale.fontSize}
          lineHeight={textScale.lineHeight}
          fontWeight={textScale.fontWeight}
          numberOfLines={1}
        >
          {title}
        </Text>
      ) : null}
      {rightIcon}
    </View>
  )
}
