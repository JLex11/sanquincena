import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { icons } from '../../assets/icons'
import { useTheme } from '../../theme/tokens'
import { EnteringView } from './EnteringView'
import { useAccessibility } from './useAccessibility'
import { useDisclosureChevron } from './useDisclosureChevron'
import { usePressFeedback } from './usePressFeedback'

export interface AdvancedOptionsProps {
  children: ReactNode
  title?: string
  summary?: string
  defaultOpen?: boolean
  /** Opens the section when a hidden field needs attention, such as a validation error. */
  openWhen?: boolean
  onExpandedChange?: (open: boolean) => void
}

/** Collapsible section for optional fields that should not compete with the essentials. */
export function AdvancedOptions({
  children,
  title = 'Opciones avanzadas',
  summary,
  defaultOpen = false,
  openWhen = false,
  onExpandedChange,
}: AdvancedOptionsProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const chevronRef = useRef<ViewRef | null>(null)
  const [open, setOpen] = useState(defaultOpen)
  const expanded = openWhen || open

  useEffect(() => {
    if (openWhen) setOpen(true)
  }, [openWhen])

  const toggle = () => {
    const next = !expanded
    setOpen(next)
    onExpandedChange?.(next)
  }
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: toggle,
    pressedScale: 0.99,
  })
  useAccessibility(
    viewRef,
    `${title}${summary ? `, ${summary}` : ''}${expanded ? ', expandido' : ', contraído'}`,
    'button',
    true,
    expanded,
    toggle,
  )
  useDisclosureChevron(chevronRef, expanded)

  return (
    <View layout={{ gap: spacing.md }}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
          minHeight: 44,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs,
        }}
        style={{
          background: colors.surfaceContainerLow,
          cornerRadius: radii.md,
        }}
      >
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {title}
          </Text>
          {summary ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
              numberOfLines={1}
            >
              {summary}
            </Text>
          ) : null}
        </View>
        <View ref={chevronRef} layout={{ width: 14, height: 14 }}>
          <Image
            image={icons.arrow}
            resizeMode="contain"
            layout={{ width: 14, height: 14 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        </View>
      </View>

      {expanded ? <EnteringView layout={{ gap: spacing.md }}>{children}</EnteringView> : null}
    </View>
  )
}
