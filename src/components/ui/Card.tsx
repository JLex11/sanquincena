import { View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, type RefObject, useCallback, useRef } from 'react'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  safeBoxShadow,
  useTheme,
  type ViewStyleProps,
} from '../../theme/tokens'
import { useAccessibility, warnMissingAccessibilityLabel } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export type CardVariant = 'surface' | 'low' | 'container' | 'warning' | 'error'

export interface CardProps {
  children?: ReactNode
  variant?: CardVariant
  padding?: number
  elevated?: boolean
  onPress?: () => void
  /** Screen-reader label when the card is pressable (button role). */
  accessibilityLabel?: string
  layout?: LayoutProps
  style?: ViewStyleProps
  /** Native view, for measuring or accessibility outside the card. */
  viewRef?: RefObject<ViewRef | null>
}

export function Card({
  children,
  variant = 'surface',
  padding,
  elevated = false,
  onPress,
  accessibilityLabel,
  layout,
  style,
  viewRef: externalViewRef,
}: CardProps) {
  const { colors, radii, spacing, isDark } = useTheme()
  const { viewRef: pressedViewRef, gestureRecognizers } = usePressFeedback({
    enabled: Boolean(onPress),
    onPress: () => onPress?.(),
    pressedScale: 0.985,
  })
  const a11yViewRef = useRef<ViewRef | null>(null)
  if (onPress && !accessibilityLabel) {
    warnMissingAccessibilityLabel('Card (onPress)', accessibilityLabel)
  }
  useAccessibility(
    a11yViewRef,
    onPress ? accessibilityLabel : undefined,
    'button',
    Boolean(onPress),
    false,
    () => onPress?.(),
  )
  const viewRef = useCallback(
    (node: ViewRef | null) => {
      pressedViewRef.current = node
      a11yViewRef.current = node
      if (externalViewRef) externalViewRef.current = node
    },
    [externalViewRef, pressedViewRef],
  )

  let background = colors.surface
  let borderColor = colors.outlineVariant

  switch (variant) {
    case 'low':
      background = colors.surfaceContainerLow
      borderColor = colors.outlineVariant
      break
    case 'container':
      background = colors.surfaceContainer
      borderColor = colors.outlineVariant
      break
    case 'warning':
      background = colors.warningContainer
      borderColor = colors.warning
      break
    case 'error':
      background = colors.errorContainer
      borderColor = colors.error
      break
    default:
      background = colors.surface
      borderColor = colors.outlineVariant
      break
  }

  const shadow = elevated
    ? safeBoxShadow([
        {
          offsetX: 0,
          offsetY: 2,
          blurRadius: 8,
          color: isDark ? '#00000040' : '#00000012',
        },
      ])
    : undefined

  return (
    <View
      ref={viewRef}
      // Sin onPress no se adjunta el recognizer: uno deshabilitado igual gana
      // el gesto sobre botones hijos (p. ej. Deshacer en ChatStatusCard).
      gestureRecognizers={onPress ? gestureRecognizers : undefined}
      isUserInteractionEnabled
      layout={{
        padding: padding ?? spacing.lg,
        ...hairlineBorderLayout(1),
        ...layout,
      }}
      style={{
        background,
        cornerRadius: radii.lg,
        ...hairlineBorderStyle(colors, borderColor),
        ...(shadow ? { boxShadow: shadow } : {}),
        ...style,
      }}
    >
      {children}
    </View>
  )
}
