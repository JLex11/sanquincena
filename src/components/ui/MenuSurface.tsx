import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { Image, useRootContext, View, type ViewRef } from 'nitro-ui-renderer'
import type { Image as LoadedImage } from 'nitro-ui-renderer/hybrids'
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { attachLiveBlur } from '../../native/backdropBlur'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../../theme/tokens'

const GLASS_TINT = '99'
const BLUR_TINT = 'B8'
const FALLBACK_ALPHA = 'E6'
const TRANSPARENT_ALPHA = '00'
const DEFAULT_BLUR_RADIUS = 18

export interface MenuSurfaceProps {
  /** Animated root owned by the caller when the surface itself is animated. */
  surfaceRef?: RefObject<ViewRef | null>
  /** Outer geometry; padding/border belong to `contentLayout`. */
  layout: LayoutProps
  cornerRadius: number
  /** Padding, gap, overflow and other geometry inside the surface. */
  contentLayout?: LayoutProps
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
  fill = false,
  blurSourceRef,
  blurRadius = DEFAULT_BLUR_RADIUS,
  snapshotBackdrop,
  fallbackAlpha = FALLBACK_ALPHA,
  children,
}: MenuSurfaceProps) {
  const { colors, isDark, scheme } = useTheme()
  const glass = isLiquidGlassSupported
  const root = useRootContext()
  const localSurfaceRef = useRef<ViewRef | null>(null)
  const measuredRef = surfaceRef ?? localSurfaceRef
  const blurTargetRef = useRef<ViewRef | null>(null)
  const [snapshotLayout, setSnapshotLayout] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  const androidBlur = Platform.OS === 'android' && !glass && blurSourceRef !== undefined
  const snapshotBlur = Platform.OS === 'android' && !glass && snapshotBackdrop !== undefined
  const backgroundLayout = {
    position: 'absolute' as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  }

  useLayoutEffect(() => {
    if (!androidBlur || !blurSourceRef) return
    const source = blurSourceRef.current
    const target = blurTargetRef.current
    if (!source || !target) return
    return attachLiveBlur(source, target, blurRadius, cornerRadius, isDark)
  }, [androidBlur, blurSourceRef, blurRadius, cornerRadius, isDark])

  useLayoutEffect(() => {
    if (!snapshotBlur) {
      setSnapshotLayout(null)
      return
    }
    const view = measuredRef.current
    if (!view) return
    const frame = view.getFrameInWindow()
    const rootFrame = root.view.getFrameInWindow()
    const rootSize = root.view.getFrame()
    setSnapshotLayout({
      left: rootFrame.x - frame.x,
      top: rootFrame.y - frame.y,
      width: rootSize.width,
      height: rootSize.height,
    })
  }, [snapshotBlur, measuredRef, root])

  const showSnapshot = snapshotBlur && snapshotBackdrop !== undefined && snapshotLayout !== null

  return (
    <View
      ref={measuredRef}
      isUserInteractionEnabled
      layout={{ ...(fill ? { flex: 1 } : {}), ...layout }}
    >
      {glass ? (
        <LiquidGlassView
          effect="regular"
          interactive={false}
          animated={false}
          colorScheme={scheme}
          tintColor={`${colors.surface}${GLASS_TINT}`}
          isUserInteractionEnabled={false}
          layout={backgroundLayout}
          style={{ cornerRadius }}
        />
      ) : (
        <>
          <View
            isUserInteractionEnabled={false}
            layout={{
              ...backgroundLayout,
              ...(snapshotBlur ? { overflow: 'hidden' } : {}),
            }}
            style={{
              background: `${colors.surface}${fallbackAlpha}`,
              cornerRadius,
            }}
          >
            {showSnapshot && snapshotLayout ? (
              <Image
                image={snapshotBackdrop}
                resizeMode="cover"
                layout={{
                  position: 'absolute',
                  left: snapshotLayout.left,
                  top: snapshotLayout.top,
                  width: snapshotLayout.width,
                  height: snapshotLayout.height,
                }}
              />
            ) : null}
          </View>
          {androidBlur ? (
            <>
              <View
                ref={blurTargetRef}
                isUserInteractionEnabled={false}
                layout={backgroundLayout}
              />
              <View
                isUserInteractionEnabled={false}
                layout={backgroundLayout}
                style={{
                  background: `${colors.surface}${BLUR_TINT}`,
                  cornerRadius,
                }}
              />
            </>
          ) : showSnapshot ? (
            <View
              isUserInteractionEnabled={false}
              layout={backgroundLayout}
              style={{
                background: `${colors.surface}${BLUR_TINT}`,
                cornerRadius,
              }}
            />
          ) : null}
        </>
      )}
      <View
        layout={{
          ...(fill ? { flex: 1 } : {}),
          ...contentLayout,
          ...hairlineBorderLayout(1),
        }}
        style={{
          cornerRadius,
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
