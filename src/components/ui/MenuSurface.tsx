import { isLiquidGlassSupported } from 'nitro-ui-glass'
import { View, type ViewRef } from 'nitro-ui-renderer'
import type { Image as LoadedImage } from 'nitro-ui-renderer/hybrids'
import { type ReactNode, type RefObject, useRef } from 'react'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../../theme/tokens'
import { GlassBackdrop } from './GlassBackdrop'

const TRANSPARENT_ALPHA = '00'

export interface MenuSurfaceProps {
  /** Animated root owned by the caller when the surface itself is animated. */
  surfaceRef?: RefObject<ViewRef | null>
  /** Outer geometry; padding/border belong to `contentLayout`. */
  layout: LayoutProps
  cornerRadius: number
  /** Padding, gap, overflow and other geometry inside the surface. */
  contentLayout?: LayoutProps
  /** Optional surface tint over the backdrop, underneath the menu rows. */
  contentTintAlpha?: string
  /** Makes the root and content fill an explicit-height parent. */
  fill?: boolean
  /** Content behind the menu; Android samples it for the live blur. */
  blurSourceRef?: RefObject<ViewRef | null>
  blurRadius?: number
  /**
   * Pre-captured blurred screen for menus without a sibling backdrop source
   * (Android header dropdowns). Aligned and clipped to the surface frame.
   */
  snapshotBackdrop?: LoadedImage
  /** Alpha suffix for the opaque-ish fallback surface, e.g. 'E6' or 'F2'. */
  fallbackAlpha?: string
  children: ReactNode
}

/**
 * Shared translucent menu material: Liquid Glass on iOS 26, live Android blur
 * when a backdrop source is available, a captured Android snapshot for header
 * dropdowns, and an alpha surface fallback. The caller owns motion and
 * geometry; this only paints the surface underneath.
 */
export function MenuSurface({
  surfaceRef,
  layout,
  cornerRadius,
  contentLayout,
  contentTintAlpha,
  fill = false,
  blurSourceRef,
  blurRadius,
  snapshotBackdrop,
  fallbackAlpha,
  children,
}: MenuSurfaceProps) {
  const { colors } = useTheme()
  const glass = isLiquidGlassSupported
  const localSurfaceRef = useRef<ViewRef | null>(null)
  const measuredRef = surfaceRef ?? localSurfaceRef

  return (
    <View
      ref={measuredRef}
      isUserInteractionEnabled
      layout={{ ...(fill ? { flex: 1 } : {}), ...layout }}
    >
      <GlassBackdrop
        cornerRadius={cornerRadius}
        blurSourceRef={blurSourceRef}
        blurRadius={blurRadius}
        snapshotBackdrop={snapshotBackdrop}
        snapshotMeasureRef={measuredRef}
        fallbackAlpha={fallbackAlpha}
      />
      <View
        layout={{
          ...(fill ? { flex: 1 } : {}),
          ...contentLayout,
          ...hairlineBorderLayout(1),
        }}
        style={{
          cornerRadius,
          ...(contentTintAlpha ? { background: `${colors.surface}${contentTintAlpha}` } : {}),
          ...hairlineBorderStyle(
            colors,
            glass ? `${colors.outlineVariant}${TRANSPARENT_ALPHA}` : colors.outlineVariant,
          ),
        }}
      >
        {children}
      </View>
    </View>
  )
}
