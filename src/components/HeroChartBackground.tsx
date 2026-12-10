import { useRootContext, View, type ViewRef } from 'nitro-ui-renderer'
import { Canvas, Circle, Group, Path } from 'nitro-ui-tgfx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '../theme/tokens'
import { heroChartGeometry } from './heroChartGeometry'

export interface HeroChartBackgroundProps {
  /** Normalized 0-100 series from projectedChartSeries; empty/short draws nothing. */
  values: readonly number[]
  /** Hex color for the wave, chosen by the caller from the safe-to-spend status. */
  tone: string
  /** Y (dp from the canvas/card top) of the highest wave point; caller derives it from card padding + title typography so the wave stays behind the amount. */
  plotTop: number
  /** Wave amplitude in dp: the lowest point sits at plotTop + plotHeight. */
  plotHeight: number
}

interface FrameSize {
  width: number
  height: number
}

/**
 * Decorative wave behind the Hoy hero card, mirroring the home-screen widget
 * chart (same smoothing, grid and marker dot — no bar). Static by design: no
 * gestures, no scrub, no accessibility copy of its own; the amounts around it
 * carry the meaning. The canvas bleeds to the card edges (clipped to the
 * card radius) while the wave itself is anchored behind the amount: the
 * fill closes to the bottom of the hero section the caller scopes it to
 * (card bottom collapsed, breakdown divider expanded), and the chart
 * padding is far smaller than the content padding.
 */
export function HeroChartBackground({
  values,
  tone,
  plotTop,
  plotHeight,
}: HeroChartBackgroundProps) {
  const controller = useRootContext()
  const { radii } = useTheme()
  const containerRef = useRef<ViewRef | null>(null)
  const [frame, setFrame] = useState<FrameSize>({ width: 0, height: 0 })

  const measure = useCallback(() => {
    const current = containerRef.current?.getFrame()
    const width = current?.width ?? 0
    const height = current?.height ?? 0
    if (!(width > 0) || !(height > 0)) return
    setFrame((previous) =>
      Math.abs(previous.width - width) < 0.5 && Math.abs(previous.height - height) < 0.5
        ? previous
        : { width, height },
    )
  }, [])

  // The band hugs its content, so it is measured after layout; a zero frame
  // means the native layout has not committed yet (retry like SegmentedControl).
  useLayoutEffect(() => {
    measure()
    let raf: number | null = null
    let attempts = 0
    const retry = () => {
      const current = containerRef.current?.getFrame()
      if (current && current.width > 0 && current.height > 0) {
        measure()
        return
      }
      if (attempts < 10) {
        attempts += 1
        raf = requestAnimationFrame(retry)
      }
    }
    retry()
    return () => {
      if (raf !== null) cancelAnimationFrame(raf)
    }
  }, [measure])

  // Rotation/fold changes the root size; re-measure so the wave follows the card.
  useEffect(() => {
    const subscription = controller.addOnSizeChangedListener(() => measure())
    return () => subscription.remove()
  }, [controller, measure])

  // No onLayout callback exists on NitroUI views (see SheetFormLayout), and
  // content-driven height changes — expanding the breakdown — do not fire
  // the root resize listener above. Re-measure after every commit,
  // debounced 120ms like SheetFormLayout; measure() no-ops when the frame
  // did not change, so the fill follows the card to its new bottom.
  useEffect(() => {
    const timer = setTimeout(measure, 120)
    return () => clearTimeout(timer)
  })

  const geometry = useMemo(
    () => heroChartGeometry(values, frame.width, frame.height, plotTop, plotHeight),
    [values, frame.width, frame.height, plotTop, plotHeight],
  )

  return (
    <View
      ref={containerRef}
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    >
      {geometry ? (
        <Canvas composite="texture" layout={{ width: frame.width, height: frame.height }}>
          <Group
            clip={{
              x: 4,
              y: 4,
              width: Math.max(0, frame.width - 8),
              height: Math.max(0, frame.height - 8),
              r: Math.max(0, radii.lg - 4),
            }}
          >
            {geometry.gridXs.map((gx) => (
              <Path
                key={`grid-${gx.toFixed(1)}`}
                path={`M ${gx.toFixed(1)} ${geometry.gridTop.toFixed(1)} L ${gx.toFixed(1)} ${frame.height.toFixed(1)}`}
                style="stroke"
                strokeWidth={1}
                color={tone}
                opacity={0.1}
              />
            ))}
            <Path path={geometry.areaPath} style="fill" color={`${tone}1A`} />
            <Path
              path={geometry.linePath}
              style="stroke"
              strokeWidth={2}
              strokeCap="round"
              strokeJoin="round"
              color={tone}
              opacity={0.45}
            />
            <Circle
              cx={geometry.endPoint.x}
              cy={geometry.endPoint.y}
              r={3}
              color={tone}
              opacity={0.65}
            />
            {geometry.marker ? (
              <Circle cx={geometry.marker.x} cy={geometry.marker.y} r={5} color={tone} />
            ) : null}
          </Group>
        </Canvas>
      ) : null}
    </View>
  )
}
