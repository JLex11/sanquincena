import { type Animator, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, type Ref, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { useTheme } from '../theme/tokens'
import { useChartReflection } from './ui/Magdalena'

export interface ChartLightHandle {
  move: (x: number, width: number) => void
  clear: () => void
}

export const ChartLight = memo(function ChartLight({
  ref,
  tab,
}: {
  ref: Ref<ChartLightHandle>
  tab: 'hoy' | 'plan'
}) {
  const { channel, light } = useChartReflection(tab)
  const { colors, motion, reducedMotion, spacing } = useTheme()
  const beam = useRef<ViewRef>(null)
  const fade = useRef<Animator | undefined>(undefined)
  const lastPosition = useRef<number | null>(null)
  const radius = spacing.xl

  useLayoutEffect(() => {
    const view = beam.current
    if (view) view.opacity = 0
    return () => {
      fade.current?.stopAnimation(true)
      if (lastPosition.current !== null) channel?.trackChart?.(null)
      lastPosition.current = null
    }
  }, [channel])

  useImperativeHandle(
    ref,
    () => ({
      move(x, width) {
        const view = beam.current
        if (!view || !Number.isFinite(x) || !(width > 0)) return
        const position = Math.max(0, Math.min(width, x))
        if (position === lastPosition.current) return
        if (lastPosition.current === null) {
          fade.current?.stopAnimation(true)
          view.opacity = 1
        }
        lastPosition.current = position
        view.setTranslation(position, 0, 0)
        // Both charts are centered within the scene. Use the actual finger
        // offset, independent of the chart's padding or the number of dates.
        if (!reducedMotion) channel?.trackChart?.(position - width / 2)
      },
      clear() {
        if (lastPosition.current === null) return
        lastPosition.current = null
        const view = beam.current
        if (!view) return
        if (reducedMotion) {
          view.opacity = 0
          return
        }
        channel?.trackChart?.(null)
        const exit = view.animate(motion.surfaceExit, motion.curve, () => {
          view.opacity = 0
        })
        fade.current = exit
        exit.startAnimation()
      },
    }),
    [channel, motion, reducedMotion],
  )

  const tint = channel ? light : colors.primary
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden' }}
    >
      <View
        ref={beam}
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, bottom: 0, left: -radius, width: radius * 2 }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: [`${tint}00`, `${tint}42`, `${tint}00`],
            start: { x: 0, y: 0.5 },
            end: { x: 1, y: 0.5 },
          },
        }}
      >
        {tab === 'hoy' && (
          <View
            isUserInteractionEnabled={false}
            layout={{ position: 'absolute', left: radius, top: 0, bottom: 0, width: 1 }}
            style={{ background: colors.onSurfaceVariant, opacity: 0.65 }}
          />
        )}
      </View>
    </View>
  )
})
