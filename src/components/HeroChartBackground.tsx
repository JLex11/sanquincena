import { useRootContext, View, type ViewRef } from 'nitro-ui-renderer'
import { Canvas, LinearGradient, Path } from 'nitro-ui-tgfx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { heroChartGeometry } from './heroChartGeometry'

export interface HeroChartBackgroundProps {
  width?: number
  /** Normalized 0-100 series from projectedChartSeries; empty/short draws nothing. */
  values: readonly number[]
  /** Hex color for the wave, chosen by the caller from the safe-to-spend status. */
  tone: string
  /** Y offset of the highest point in the dedicated chart band. */
  plotTop: number
  /** Wave amplitude in dp: the lowest point sits at plotTop + plotHeight. */
  plotHeight: number
}

interface FrameSize {
  width: number
  height: number
}

/** Static projection beneath the daily amount. The surrounding text carries the financial meaning. */
export function HeroChartBackground({
  width,
  values,
  tone,
  plotTop,
  plotHeight,
}: HeroChartBackgroundProps) {
  const controller = useRootContext()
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

  useEffect(() => {
    if (width !== undefined) return
    const subscription = controller.addOnSizeChangedListener(() => measure())
    return () => subscription.remove()
  }, [controller, measure, width])

  const chartWidth = width ?? frame.width
  const geometry = useMemo(
    () => heroChartGeometry(values, chartWidth, frame.height, plotTop, plotHeight),
    [values, chartWidth, frame.height, plotTop, plotHeight],
  )

  return (
    <View
      ref={containerRef}
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    >
      {geometry ? (
        <Canvas composite="texture" layout={{ width: chartWidth, height: frame.height }}>
          <Path path={geometry.areaPath} style="fill">
            <LinearGradient
              start={{ x: 0, y: plotTop }}
              end={{ x: 0, y: frame.height }}
              colors={[`${tone}35`, `${tone}00`]}
            />
          </Path>
          <Path
            path={geometry.linePath}
            style="stroke"
            strokeWidth={2}
            strokeCap="round"
            strokeJoin="round"
            color={tone}
          />
        </Canvas>
      ) : null}
    </View>
  )
}
