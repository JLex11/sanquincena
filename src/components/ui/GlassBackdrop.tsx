import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { Image, useRootContext, View, type ViewRef } from 'nitro-ui-renderer'
import type { Image as LoadedImage } from 'nitro-ui-renderer/hybrids'
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { attachLiveBlur } from '../../native/backdropBlur'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'

const GLASS_TINT_ALPHA = { light: '80', dark: '99' } as const
const BLUR_TINT = { light: '99', dark: 'B8' } as const
const DEFAULT_FALLBACK_ALPHA = { light: 'D9', dark: 'E6' } as const
const DEFAULT_BLUR_RADIUS = 18
const backgroundLayout = {
  position: 'absolute' as const,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
}

export interface GlassBackdropProps {
  cornerRadius: number
  /** Content behind the surface; Android samples it for the live blur. */
  blurSourceRef?: RefObject<ViewRef | null>
  blurRadius?: number
  /**
   * Pre-captured blurred screen for surfaces without a sibling backdrop source
   * (Android header dropdowns). Aligned and clipped to the measured frame.
   */
  snapshotBackdrop?: LoadedImage
  /** View whose frame aligns a snapshot backdrop; defaults to the backdrop's own frame. */
  snapshotMeasureRef?: RefObject<ViewRef | null>
  /** Alpha suffix for the opaque-ish fallback surface; defaults to D9 light / E6 dark. */
  fallbackAlpha?: string
  /** Makes iOS 26 Liquid Glass respond to touches. Defaults to false. */
  glassInteractive?: boolean
  /** Liquid Glass tint alpha suffix; defaults to 80 light / 99 dark. */
  glassTintAlpha?: string
  /** Hairline color for non-glass fallbacks. Omit to paint no border. */
  borderColor?: string
}

/**
 * Shared translucent material: Liquid Glass on iOS 26, live Android blur when
 * a backdrop source is available, a captured Android snapshot for header
 * dropdowns, and an alpha surface fallback. Callers own geometry and content;
 * this only paints the surface underneath.
 */
export function GlassBackdrop({
  cornerRadius,
  blurSourceRef,
  blurRadius = DEFAULT_BLUR_RADIUS,
  snapshotBackdrop,
  snapshotMeasureRef,
  fallbackAlpha,
  glassInteractive = false,
  glassTintAlpha,
  borderColor,
}: GlassBackdropProps) {
  const { colors, isDark, scheme } = useTheme()
  // Light surfaces are more see-through; dark keeps the stronger veil.
  const resolvedFallbackAlpha = fallbackAlpha ?? DEFAULT_FALLBACK_ALPHA[scheme]
  const resolvedGlassTintAlpha = glassTintAlpha ?? GLASS_TINT_ALPHA[scheme]
  const blurTintAlpha = BLUR_TINT[scheme]
  const glass = isLiquidGlassSupported
  const root = useRootContext()
  const targetRef = useRef<ViewRef | null>(null)
  const snapshotRef = useRef<ViewRef | null>(null)
  const [snapshotLayout, setSnapshotLayout] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  const androidBlur = Platform.OS === 'android' && !glass && blurSourceRef !== undefined
  const snapshotBlur = Platform.OS === 'android' && !glass && snapshotBackdrop !== undefined

  const attachmentRef = useRef<{
    source: ViewRef
    target: ViewRef
    radius: number
    cornerRadius: number
    dark: boolean
  } | null>(null)
  const detachRef = useRef<(() => void) | null>(null)
  const detachBlur = useCallback(() => {
    detachRef.current?.()
    detachRef.current = null
    attachmentRef.current = null
  }, [])

  useLayoutEffect(() => detachBlur, [detachBlur])

  // No dependency list: source views can be swapped by conditional branches
  // without changing the RefObject identity. Re-check identity every render and
  // only reattach when the source, target, radius, or theme actually changed.
  useLayoutEffect(() => {
    if (!androidBlur || !blurSourceRef) {
      detachBlur()
      return
    }
    const source = blurSourceRef.current
    const target = targetRef.current
    if (!source || !target) {
      detachBlur()
      return
    }
    const current = attachmentRef.current
    if (
      current &&
      current.source === source &&
      current.target === target &&
      current.radius === blurRadius &&
      current.cornerRadius === cornerRadius &&
      current.dark === isDark
    ) {
      return
    }
    detachBlur()
    detachRef.current = attachLiveBlur(source, target, blurRadius, cornerRadius, isDark)
    attachmentRef.current = {
      source,
      target,
      radius: blurRadius,
      cornerRadius,
      dark: isDark,
    }
  })

  useLayoutEffect(() => {
    if (!snapshotBlur) {
      setSnapshotLayout(null)
      return
    }
    // A parent HostComponent's ref is attached after child layout effects run,
    // so fall back to the backdrop's own full-bleed view on initial mount.
    const view = snapshotMeasureRef?.current ?? snapshotRef.current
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
  }, [snapshotBlur, snapshotMeasureRef, root])

  const showSnapshot = snapshotBlur && snapshotBackdrop !== undefined && snapshotLayout !== null

  if (glass) {
    return (
      <LiquidGlassView
        effect="regular"
        interactive={glassInteractive}
        animated={false}
        colorScheme={scheme}
        tintColor={`${colors.surface}${resolvedGlassTintAlpha}`}
        isUserInteractionEnabled={glassInteractive}
        layout={backgroundLayout}
        style={{ cornerRadius }}
      />
    )
  }

  return (
    <>
      <View
        ref={snapshotRef}
        isUserInteractionEnabled={false}
        layout={{
          ...backgroundLayout,
          ...(snapshotBlur ? { overflow: 'hidden' } : {}),
        }}
        style={{
          background: `${colors.surface}${resolvedFallbackAlpha}`,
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
          <View ref={targetRef} isUserInteractionEnabled={false} layout={backgroundLayout} />
          <View
            isUserInteractionEnabled={false}
            layout={backgroundLayout}
            style={{
              background: `${colors.surface}${blurTintAlpha}`,
              cornerRadius,
            }}
          />
        </>
      ) : showSnapshot ? (
        <View
          isUserInteractionEnabled={false}
          layout={backgroundLayout}
          style={{
            background: `${colors.surface}${blurTintAlpha}`,
            cornerRadius,
          }}
        />
      ) : null}
      {borderColor ? (
        <View
          isUserInteractionEnabled={false}
          layout={{ ...backgroundLayout, ...hairlineBorderLayout(1) }}
          style={{
            cornerRadius,
            ...hairlineBorderStyle(colors, borderColor),
          }}
        />
      ) : null}
    </>
  )
}
