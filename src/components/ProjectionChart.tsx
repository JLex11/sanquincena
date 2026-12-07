import {
  GestureRecognizerState,
  Text as NativeText,
  PanGestureRecognizer,
  TapGestureRecognizer,
  useRootContext,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  Canvas,
  DashPathEffect,
  Group,
  LinearGradient,
  Path,
  Rect,
  Text as TgfxText,
} from 'nitro-ui-tgfx'
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { formatCOP, formatSpanishDate } from '../domain/format'
import type { DailyProjectionPoint } from '../domain/types'
import { useTheme } from '../theme/tokens'
import { chartScrubIndex, chartStripIndex } from './chartScrub'
import { useAccessibility } from './ui/useAccessibility'

export interface ChartScrubReadout {
  readonly index: number
  readonly dateISO: string
  readonly total: number
  readonly simulatedTotal?: number
}

export interface ProjectionChartProps {
  points: readonly DailyProjectionPoint[]
  simulatedPoints?: readonly DailyProjectionPoint[] | null
  liquidityFloor: number
  horizonDays: 90 | 365
  onScrubChange?: (readout: ChartScrubReadout | null) => void
  scrubResetToken?: number
  width?: number
  height?: number
}

const DEFAULT_HEIGHT = 196
const PAD_TOP = 18
const PAD_BOTTOM = 16
const PAD_X = 6
const STRIP_COUNT = 16

function createPanGesture(): PanGestureRecognizer {
  const gesture = new PanGestureRecognizer()
  try {
    gesture.minimumNumberOfTouches = 1
    gesture.maximumNumberOfTouches = 1
  } catch {
    // The renderer can release the object between creation and configuration.
  }
  return gesture
}

function createTapGestures(): TapGestureRecognizer[] {
  return Array.from({ length: STRIP_COUNT }, () => new TapGestureRecognizer())
}

function AccessibleChartStrip({
  recognizers,
  point,
  simulatedPoint,
  onSelect,
}: {
  recognizers: TapGestureRecognizer[]
  point: DailyProjectionPoint | undefined
  simulatedPoint: DailyProjectionPoint | undefined
  onSelect: () => void
}) {
  const viewRef = useRef<ViewRef | null>(null)
  const label = point
    ? `${formatSpanishDate(point.dateISO, 'medium')}, saldo proyectado ${formatCOP(point.total)}${simulatedPoint ? `, simulado ${formatCOP(simulatedPoint.total)}` : ''}`
    : undefined
  useAccessibility(viewRef, label, 'button', Boolean(point), false, onSelect)
  return (
    <View
      ref={viewRef}
      gestureRecognizers={recognizers}
      isUserInteractionEnabled
      layout={{ flex: 1, height: '100%' }}
    />
  )
}

function clampNumber(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

function buildPolylinePath(pts: readonly { x: number; y: number }[]): string {
  if (pts.length === 0) return ''
  const first = pts[0]!
  const commands: string[] = [`M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`]
  let lastX = first.x.toFixed(1)
  let lastY = first.y.toFixed(1)

  for (let i = 1; i < pts.length; i++) {
    const pt = pts[i]!
    const fx = pt.x.toFixed(1)
    const fy = pt.y.toFixed(1)
    if (fx !== lastX || fy !== lastY || i === pts.length - 1) {
      commands.push(`L ${fx} ${fy}`)
      lastX = fx
      lastY = fy
    }
  }
  return commands.join(' ')
}

function useContainerHostWidth(): number {
  const controller = useRootContext()
  const store = useMemo(() => {
    const view = controller.view
    const initialWidth = view.getFrame().width
    let snapshot = Number.isFinite(initialWidth) && initialWidth > 0 ? initialWidth : 0
    return {
      getSnapshot: () => snapshot,
      subscribe: (onChange: () => void) => {
        const sub = controller.addOnSizeChangedListener((size) => {
          const next = Number.isFinite(size.width) && size.width > 0 ? size.width : 0
          if (next === snapshot) return
          snapshot = next
          onChange()
        })
        return () => {
          sub.remove()
        }
      },
    }
  }, [controller])

  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export const ProjectionChart = memo(function ProjectionChart({
  points,
  simulatedPoints = null,
  liquidityFloor,
  horizonDays,
  onScrubChange,
  scrubResetToken = 0,
  width: propWidth,
  height = DEFAULT_HEIGHT,
}: ProjectionChartProps) {
  const { colors, spacing, typography } = useTheme()
  const hostWidth = useContainerHostWidth()
  const containerRef = useRef<ViewRef | null>(null)
  const [measuredWidth, setMeasuredWidth] = useState<number>(0)
  const measuredHostWidthRef = useRef<number>(0)

  useLayoutEffect(() => {
    const frameWidth = containerRef.current?.getFrame().width ?? 0
    const previousHostWidth = measuredHostWidthRef.current
    measuredHostWidthRef.current = hostWidth
    if (previousHostWidth > 0 && hostWidth > 0 && previousHostWidth !== hostWidth) {
      // Resumen's full-width card has fixed horizontal padding; View exposes no layout-change listener.
      setMeasuredWidth((prev) => (prev > 0 ? Math.max(1, prev + hostWidth - previousHostWidth) : 0))
      return
    }
    if (Number.isFinite(frameWidth) && frameWidth > 0) {
      setMeasuredWidth((prev) => (Math.abs(prev - frameWidth) > 0.5 ? frameWidth : prev))
    }
  }, [hostWidth])

  const fallbackWidth = Math.max(
    1,
    (hostWidth > 0 ? hostWidth : 360) - (spacing.pageMargin * 2 + spacing.lg * 2 + 2),
  )
  const rawChartWidth =
    propWidth !== undefined && Number.isFinite(propWidth) && propWidth > 0
      ? propWidth
      : measuredWidth > 0
        ? measuredWidth
        : fallbackWidth
  const chartWidth = rawChartWidth <= 0 ? 1 : Math.max(1, Math.round(rawChartWidth))
  const chartHeight = height <= 0 ? DEFAULT_HEIGHT : Math.max(120, Math.round(height))

  const plotW = Math.max(1, chartWidth - PAD_X * 2)
  const plotH = Math.max(1, chartHeight - PAD_TOP - PAD_BOTTOM)

  const geometry = useMemo(() => {
    // One pass over up to ~730 points: spreading them into Math.min/Math.max
    // allocates a values array and can overflow the argument list.
    let rawMin = Number.POSITIVE_INFINITY
    let rawMax = Number.NEGATIVE_INFINITY
    let hasValue = false
    const include = (value: number) => {
      if (!Number.isFinite(value)) return
      hasValue = true
      if (value < rawMin) rawMin = value
      if (value > rawMax) rawMax = value
    }
    for (const pt of points) include(pt.total)
    if (simulatedPoints) {
      for (const pt of simulatedPoints) include(pt.total)
    }
    if (Number.isFinite(liquidityFloor) && liquidityFloor > 0) {
      include(liquidityFloor)
    }

    let minVal: number
    let maxVal: number
    if (!hasValue) {
      minVal = -100_000
      maxVal = 100_000
    } else if (rawMax === rawMin) {
      const pad = Math.max(100_000, Math.abs(rawMax) * 0.1)
      minVal = rawMin - pad
      maxVal = rawMax + pad
    } else {
      const rawSpan = rawMax - rawMin
      minVal = rawMin - rawSpan * 0.12
      maxVal = rawMax + rawSpan * 0.12
    }

    const span = Math.max(1, maxVal - minVal)
    const count = points.length

    const xAt = (idx: number): number => {
      if (count <= 1) return PAD_X + plotW / 2
      return PAD_X + (idx / Math.max(1, count - 1)) * plotW
    }

    const yAt = (val: number): number => {
      const normalized = (val - minVal) / span
      return PAD_TOP + plotH - normalized * plotH
    }

    const realCoords = points.map((pt, i) => ({
      x: xAt(i),
      y: yAt(pt.total),
    }))

    const realLinePath =
      realCoords.length === 0
        ? `M ${PAD_X.toFixed(1)} ${(PAD_TOP + plotH / 2).toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${(PAD_TOP + plotH / 2).toFixed(1)}`
        : realCoords.length === 1
          ? `M ${PAD_X.toFixed(1)} ${realCoords[0]!.y.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${realCoords[0]!.y.toFixed(1)}`
          : buildPolylinePath(realCoords)

    const areaBaselineY = clampNumber(
      minVal < 0 && maxVal > 0 ? yAt(0) : PAD_TOP + plotH,
      PAD_TOP,
      PAD_TOP + plotH,
    )
    const realAreaPath =
      realCoords.length >= 2
        ? `${realLinePath} L ${realCoords[realCoords.length - 1]!.x.toFixed(1)} ${areaBaselineY.toFixed(1)} L ${realCoords[0]!.x.toFixed(1)} ${areaBaselineY.toFixed(1)} Z`
        : ''

    let simCoords: { x: number; y: number }[] = []
    let simLinePath = ''
    if (simulatedPoints && simulatedPoints.length > 0) {
      const simCount = simulatedPoints.length
      simCoords = simulatedPoints.map((pt, i) => ({
        x: simCount <= 1 ? PAD_X + plotW / 2 : PAD_X + (i / Math.max(1, simCount - 1)) * plotW,
        y: yAt(pt.total),
      }))
      simLinePath =
        simCoords.length === 1
          ? `M ${PAD_X.toFixed(1)} ${simCoords[0]!.y.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${simCoords[0]!.y.toFixed(1)}`
          : buildPolylinePath(simCoords)
    }

    const showZeroLine = minVal < 0 && maxVal > 0
    const zeroY = showZeroLine ? yAt(0) : 0

    const showFloorLine = Number.isFinite(liquidityFloor) && liquidityFloor > 0
    const floorY = showFloorLine ? clampNumber(yAt(liquidityFloor), PAD_TOP, PAD_TOP + plotH) : 0

    const gridYs = [0.25, 0.5, 0.75].map((ratio) => PAD_TOP + plotH * ratio)

    return {
      minVal,
      maxVal,
      realCoords,
      realLinePath,
      realAreaPath,
      simCoords,
      simLinePath,
      showZeroLine,
      zeroY,
      showFloorLine,
      floorY,
      gridYs,
    }
  }, [points, simulatedPoints, liquidityFloor, plotW, plotH])

  const scrubGuideRef = useRef<ViewRef | null>(null)
  const scrubDotRef = useRef<ViewRef | null>(null)
  const simDotRef = useRef<ViewRef | null>(null)

  useLayoutEffect(() => {
    scrubGuideRef.current?.setHidden(true)
    scrubDotRef.current?.setHidden(true)
    simDotRef.current?.setHidden(true)
  }, [])

  const pointsRef = useRef(points)
  const simPointsRef = useRef(simulatedPoints)
  const geometryRef = useRef(geometry)
  const plotWRef = useRef(plotW)
  const onScrubChangeRef = useRef(onScrubChange)
  pointsRef.current = points
  simPointsRef.current = simulatedPoints
  geometryRef.current = geometry
  plotWRef.current = plotW
  onScrubChangeRef.current = onScrubChange

  const activeIdxRef = useRef<number | null>(null)

  const applyScrubIndex = useCallback((nextIndex: number | null) => {
    const pts = pointsRef.current
    if (nextIndex === null || pts.length === 0) {
      if (activeIdxRef.current !== null) {
        activeIdxRef.current = null
        scrubGuideRef.current?.setHidden(true)
        scrubDotRef.current?.setHidden(true)
        simDotRef.current?.setHidden(true)
        onScrubChangeRef.current?.(null)
      }
      return
    }

    const clamped = clampNumber(Math.round(nextIndex), 0, pts.length - 1)
    const coord = geometryRef.current.realCoords[clamped]
    const pt = pts[clamped]
    if (!coord || !pt) return

    activeIdxRef.current = clamped
    scrubGuideRef.current?.setTranslation(coord.x, 0, 0)
    scrubDotRef.current?.setTranslation(coord.x - 6.5, coord.y - 6.5, 0)
    scrubGuideRef.current?.setHidden(false)
    scrubDotRef.current?.setHidden(false)

    const simPts = simPointsRef.current
    const simCoord = geometryRef.current.simCoords[clamped]
    const simPt = simPts?.[clamped]
    if (simCoord && simPt) {
      simDotRef.current?.setTranslation(simCoord.x - 5.5, simCoord.y - 5.5, 0)
      simDotRef.current?.setHidden(false)
    } else {
      simDotRef.current?.setHidden(true)
    }

    onScrubChangeRef.current?.({
      index: clamped,
      dateISO: pt.dateISO,
      total: pt.total,
      simulatedTotal: simPt?.total,
    })
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: these deps are deliberate reset triggers for the scrub state
  useEffect(() => {
    const hadActiveScrub = activeIdxRef.current !== null
    activeIdxRef.current = null
    scrubGuideRef.current?.setHidden(true)
    scrubDotRef.current?.setHidden(true)
    simDotRef.current?.setHidden(true)
    if (hadActiveScrub) {
      onScrubChangeRef.current?.(null)
    }
  }, [
    points,
    simulatedPoints,
    liquidityFloor,
    scrubResetToken,
    horizonDays,
    colors,
    chartWidth,
    chartHeight,
  ])

  const [panGesture, setPanGesture] = useState(createPanGesture)
  const panRecreateRef = useRef(0)
  const panRecognizers = useMemo(() => [panGesture], [panGesture])

  const [stripRecognizers, setStripRecognizers] = useState(createTapGestures)
  const stripRecreateRef = useRef(0)
  const stripGestureLists = useMemo(() => stripRecognizers.map((rec) => [rec]), [stripRecognizers])

  useEffect(() => {
    const recreatePan = () => {
      if (panRecreateRef.current >= 3) return
      panRecreateRef.current += 1
      setPanGesture(createPanGesture())
    }

    try {
      panGesture.minimumNumberOfTouches = 1
      panGesture.maximumNumberOfTouches = 1
      panGesture.gestureRecognizerShouldBegin = (recognizer, view) => {
        const t = recognizer.translation(view)
        const vel = recognizer.velocity(view)
        return Math.abs(t.x) >= Math.abs(t.y) || Math.abs(vel.x) > Math.abs(vel.y)
      }
      panGesture.onPan = (recognizer) => {
        const pts = pointsRef.current
        if (pts.length === 0) return

        if (
          recognizer.state === GestureRecognizerState.Began ||
          recognizer.state === GestureRecognizerState.Changed
        ) {
          const nextIdx = chartScrubIndex(
            recognizer.locationInAttachedView().x,
            PAD_X,
            plotWRef.current,
            pts.length,
          )
          if (nextIdx !== activeIdxRef.current) {
            applyScrubIndex(nextIdx)
          }
          return
        }

        if (recognizer.state === GestureRecognizerState.Ended) {
          // Keep the last readout after the drag: the projection stays on the
          // point where the user released it and "Volver a hoy" clears it.
          return
        }

        if (
          recognizer.state === GestureRecognizerState.Cancelled ||
          recognizer.state === GestureRecognizerState.Failed
        ) {
          applyScrubIndex(null)
        }
      }
      panRecreateRef.current = 0
    } catch {
      recreatePan()
    }

    try {
      stripRecognizers.forEach((tapRec, stripIndex) => {
        tapRec.onTap = () => {
          const pts = pointsRef.current
          if (pts.length === 0) return
          const targetIdx = chartStripIndex(stripIndex, pts.length, STRIP_COUNT)
          if (
            activeIdxRef.current !== null &&
            Math.abs(activeIdxRef.current - targetIdx) <=
              Math.max(1, Math.floor(pts.length / (STRIP_COUNT * 2)))
          ) {
            applyScrubIndex(null)
            return
          }
          applyScrubIndex(targetIdx)
        }
      })
      stripRecreateRef.current = 0
    } catch {
      if (stripRecreateRef.current < 3) {
        stripRecreateRef.current += 1
        setStripRecognizers(createTapGestures())
      }
    }
  }, [panGesture, stripRecognizers, applyScrubIndex])

  useEffect(() => {
    return () => {
      try {
        panGesture.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [panGesture])

  useEffect(() => {
    return () => {
      for (const tapRec of stripRecognizers) {
        try {
          tapRec.dispose()
        } catch {
          // Already released by the renderer.
        }
      }
    }
  }, [stripRecognizers])
  const xAxisLabels = useMemo(() => {
    if (points.length === 0) return []
    const targetCount = horizonDays === 90 ? 4 : 5
    if (points.length <= targetCount) {
      return points.map((p) => formatSpanishDate(p.dateISO, 'short'))
    }
    const labels: string[] = []
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.round((i / (targetCount - 1)) * (points.length - 1))
      const pt = points[idx]
      if (pt) {
        labels.push(formatSpanishDate(pt.dateISO, 'short'))
      }
    }
    return labels
  }, [points, horizonDays])

  return (
    <View layout={{ gap: spacing.xs }}>
      <View
        ref={containerRef}
        gestureRecognizers={panRecognizers}
        isUserInteractionEnabled
        layout={{
          width: '100%',
          height: chartHeight,
          position: 'relative',
        }}
      >
        <Canvas composite="texture" layout={{ width: chartWidth, height: chartHeight }}>
          <Group picture>
            <Rect x={0} y={0} width={chartWidth} height={chartHeight} color={colors.surface} />
            {geometry.gridYs.map((gy) => (
              <Path
                key={`grid-${gy}`}
                path={`M ${PAD_X.toFixed(1)} ${gy.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${gy.toFixed(1)}`}
                style="stroke"
                strokeWidth={1}
                color={colors.outlineVariant}
                opacity={0.7}
              />
            ))}
          </Group>

          {geometry.showZeroLine ? (
            <Group>
              <Path
                path={`M ${PAD_X.toFixed(1)} ${geometry.zeroY.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${geometry.zeroY.toFixed(1)}`}
                style="stroke"
                strokeWidth={1}
                color={colors.error}
                opacity={0.45}
              >
                <DashPathEffect intervals={[2, 4]} />
              </Path>
              <TgfxText
                x={PAD_X + 4}
                y={Math.max(12, geometry.zeroY - 5)}
                text="$0"
                color={colors.error}
                fontSize={10}
                opacity={0.8}
              />
            </Group>
          ) : null}

          {geometry.showFloorLine ? (
            <Group>
              <Path
                path={`M ${PAD_X.toFixed(1)} ${geometry.floorY.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${geometry.floorY.toFixed(1)}`}
                style="stroke"
                strokeWidth={1.5}
                color={colors.warning}
              >
                <DashPathEffect intervals={[4, 4]} />
              </Path>
              <TgfxText
                x={PAD_X + 4}
                y={Math.max(12, geometry.floorY - 5)}
                text={`Piso ${formatCOP(liquidityFloor, { compact: true })}`}
                color={colors.onWarningContainer}
                fontSize={10}
              />
            </Group>
          ) : null}

          {geometry.realAreaPath !== '' ? (
            <Path path={geometry.realAreaPath} style="fill">
              <LinearGradient
                start={{ x: 0, y: PAD_TOP }}
                end={{ x: 0, y: PAD_TOP + plotH }}
                colors={[`${colors.primary}29`, `${colors.primary}00`]}
              />
            </Path>
          ) : null}

          {geometry.simLinePath !== '' ? (
            <Path
              path={geometry.simLinePath}
              style="stroke"
              strokeWidth={2}
              strokeCap="round"
              strokeJoin="round"
              color={colors.outline}
            >
              <DashPathEffect intervals={[5, 4]} />
            </Path>
          ) : null}

          <Path
            path={geometry.realLinePath}
            style="stroke"
            strokeWidth={2.5}
            strokeCap="round"
            strokeJoin="round"
            color={colors.primary}
          />
        </Canvas>

        <View
          ref={scrubGuideRef}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', left: 0, top: PAD_TOP, width: 1, height: plotH }}
          style={{ background: colors.onSurfaceVariant }}
        />
        <View
          ref={simDotRef}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', left: 0, top: 0, width: 11, height: 11 }}
          style={{ background: colors.surface, cornerRadius: 5.5 }}
        >
          <View
            isUserInteractionEnabled={false}
            layout={{ position: 'absolute', left: 2, top: 2, width: 7, height: 7 }}
            style={{ background: colors.outline, cornerRadius: 3.5 }}
          />
        </View>
        <View
          ref={scrubDotRef}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', left: 0, top: 0, width: 13, height: 13 }}
          style={{ background: colors.surface, cornerRadius: 6.5 }}
        >
          <View
            isUserInteractionEnabled={false}
            layout={{ position: 'absolute', left: 2, top: 2, width: 9, height: 9 }}
            style={{ background: colors.primary, cornerRadius: 4.5 }}
          />
        </View>

        <View
          layout={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            flexDirection: 'row',
          }}
        >
          {stripGestureLists.map((recognizers, idx) => {
            const pointIndex = chartStripIndex(idx, points.length, STRIP_COUNT)
            return (
              <AccessibleChartStrip
                // biome-ignore lint/suspicious/noArrayIndexKey: strips are fixed positional cells
                key={`strip-${idx}`}
                recognizers={recognizers}
                point={points[pointIndex]}
                simulatedPoint={simulatedPoints?.[pointIndex]}
                onSelect={() => applyScrubIndex(pointIndex)}
              />
            )
          })}
        </View>
      </View>

      {xAxisLabels.length > 0 ? (
        <View
          layout={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingHorizontal: PAD_X,
          }}
        >
          {xAxisLabels.map((lbl) => (
            <NativeText
              key={`axis-${lbl}`}
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
              numberOfLines={1}
            >
              {lbl}
            </NativeText>
          ))}
        </View>
      ) : null}
    </View>
  )
})
