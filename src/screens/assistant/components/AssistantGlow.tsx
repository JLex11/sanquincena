import { View, type ViewRef } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef } from 'react'
import { useTheme } from '../../../theme/tokens'

/**
 * Ambient bloom behind the empty conversation.
 *
 * The reference effect (Gemini) is a soft elliptical falloff, not a blur. Two
 * static linear gradients approximate it: a long vertical ramp that sets the
 * height of the bloom plus a hotter band against the bottom edge. No bitmap,
 * no blur pass, no work per frame — only two shaded rectangles composited by
 * the GPU. This is the documented exception to "no new gradients": it backs the
 * single conversational surface and disappears as soon as a turn exists.
 */
export function AssistantGlow() {
  const { colors, isDark, motion } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.opacity = 0
    view
      .animate(motion.surfaceEnter, motion.curve, () => {
        view.opacity = 1
      })
      .startAnimation()
  }, [motion.curve, motion.surfaceEnter])

  // Alpha over the canvas, appended to the six-digit token. Dark carries the
  // bloom; light only leaves a tint because its contrast budget is tighter.
  const tint = colors.primary
  const mid = isDark ? '20' : '0A'
  const peak = isDark ? '45' : '12'
  const core = isDark ? '2C' : '0C'

  return (
    <View
      ref={viewRef}
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden' }}
    >
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: [`${tint}00`, `${tint}${mid}`, `${tint}${peak}`],
            locations: [0, 0.55, 1],
            start: { x: 0.5, y: 0 },
            end: { x: 0.5, y: 1 },
          },
        }}
      />
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '24%' }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: [`${tint}00`, `${tint}${core}`],
            locations: [0, 1],
            start: { x: 0.5, y: 0 },
            end: { x: 0.5, y: 1 },
          },
        }}
      />
    </View>
  )
}
