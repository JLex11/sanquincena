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
  Circle,
  DashPathEffect,
  Group,
  LinearGradient,
  Path,
  Rect,
  Text as TgfxText,
} from 'nitro-ui-tgfx'
import {
  memo,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { formatCOP, formatSpanishDate } from '../domain/format'
import type { DailyProjectionPoint } from '../domain/types'
import { hapticImpact, hapticSelection } from '../native/haptics'
import { motion as baseMotion, useTheme } from '../theme/tokens'
import { ChartLight, type ChartLightHandle } from './ChartLight'
import { chartAnnotations, type ScenarioOverlay } from './chartAnnotations'
import {
  type ChartRange,
  chartRangeFor,
  clipCoordsToRight,
  lerpChartRange,
  zoomWindowDays,
} from './chartGeometry'
import { chartScrubIndex, chartStripTargets, crossesLandmark } from './chartScrub'
import { useAdaptiveLayout } from './ui/Adaptive'
import { useAccessibility } from './ui/useAccessibility'

export interface ChartScrubReadout {
  readonly index: number
  readonly dateISO: string
  readonly total: number
  readonly simulatedTotal?: number
}

export interface ProjectionChartHandle {
  select: (index: number | null) => void
}

export interface ProjectionChartProps {
  ref?: Ref<ProjectionChartHandle>
  minimumIndex?: number
  backdropColor?: string
  scenarioOverlay?: ScenarioOverlay
  points: readonly DailyProjectionPoint[]
  simulatedPoints?: readonly DailyProjectionPoint[] | null
  liquidityFloor: number
  horizonDays: 90 | 365
  onScrubChange?: (readout: ChartScrubReadout | null) => void
  /** Restore the pinned date when a temporary drag preview ends. */
  previewOnDrag?: boolean
  /** Screens that already handle haptics through onScrubChange keep this off. */
  hapticCues?: boolean
  scrubResetToken?: number
  width?: number
  height?: number
}

const DEFAULT_HEIGHT = 196
const PAD_TOP = 18
const PAD_BOTTOM = 16
const PAD_X = 6
const FLOOR_LABEL_WIDTH = 132
const STRIP_COUNT = 16

function stripMarker(
  annotations: ReturnType<typeof chartAnnotations> | null,
  index: number,
  chartWidth: number,
) {
  return annotations?.markers.find(
    (m) => Math.min(STRIP_COUNT - 1, Math.floor((m.x / chartWidth) * STRIP_COUNT)) === index,
  )
}

/**
 * One frame of the horizon zoom: the day window and Y range interpolated
 * between the previous horizon and the target one, drawn over the longer of
 * the two series (both share the same start date) so the line expands or
 * contracts instead of snapping to the new slice.
 */
interface ZoomFrame {
  readonly windowDays: number
  readonly range: ChartRange
  readonly sourcePoints: readonly DailyProjectionPoint[]
  readonly sourceSimulatedPoints: readonly DailyProjectionPoint[] | null
}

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

// Memoized: during the horizon zoom the chart re-renders per rAF frame,
// but a strip's point/simulated point only change with the series, so the
// a11y label is formatted once per [points, simulatedPoints] change.
const AccessibleChartStrip = memo(function AccessibleChartStrip({
  recognizers,
  point,
  simulatedPoint,
  capital,
  annotation,
  index,
  onSelect,
}: {
  recognizers: TapGestureRecognizer[]
  point: DailyProjectionPoint | undefined
  simulatedPoint: DailyProjectionPoint | undefined
  capital: boolean
  annotation: string | undefined
  index: number
  onSelect: (index: number) => void
}) {
  const viewRef = useRef<ViewRef | null>(null)
  const label = useMemo(
    () =>
      point
        ? `${annotation ? `${annotation}, ` : ''}${formatSpanishDate(point.dateISO, 'medium')}, ${capital ? 'capital pendiente' : 'saldo proyectado'} ${formatCOP(point.total)}${simulatedPoint ? `, simulado ${formatCOP(simulatedPoint.total)}` : ''}`
        : undefined,
    [point, simulatedPoint, capital, annotation],
  )
  const handleSelect = useCallback(() => onSelect(index), [index, onSelect])
  useAccessibility(viewRef, label, 'button', Boolean(point), false, handleSelect)
  return (
    <View
      ref={viewRef}
      gestureRecognizers={recognizers}
      isUserInteractionEnabled
      layout={{ flex: 1, height: '100%' }}
    />
  )
})

function clampNumber(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

// When the series is denser than the plot is wide, points sharing a 1px X
// column are pixel-collinear: keep only each column's first and last point
// for the SVG path. The full coordinate arrays stay untouched for scrub
// index mapping; the first and last points overall are always kept.
function decimateCoordsByXColumn(
  coords: readonly { x: number; y: number }[],
  plotW: number,
): readonly { x: number; y: number }[] {
  if (coords.length <= plotW) return coords
  const decimated: { x: number; y: number }[] = []
  let lastColumn: number | undefined
  let columnLastIndex = -1
  for (const pt of coords) {
    const column = Math.round(pt.x)
    if (column !== lastColumn) {
      lastColumn = column
      columnLastIndex = -1
      decimated.push(pt)
    } else if (columnLastIndex === -1) {
      decimated.push(pt)
      columnLastIndex = decimated.length - 1
    } else {
      decimated[columnLastIndex] = pt
    }
  }
  return decimated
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
  ref,
  minimumIndex,
  backdropColor,
  points,
  simulatedPoints = null,
  liquidityFloor: requestedFloor,
  scenarioOverlay,
  horizonDays,
  onScrubChange,
  previewOnDrag = false,
  hapticCues = false,
  scrubResetToken = 0,
  width: propWidth,
  height = DEFAULT_HEIGHT,
}: ProjectionChartProps) {
  const { colors, spacing, typography, motion, reducedMotion, radii } = useTheme()
  const capital = scenarioOverlay?.capital === true
  const liquidityFloor = capital ? 0 : requestedFloor
  const foregroundSimulation = !!scenarioOverlay && !!simulatedPoints?.length
  const hostWidth = useContainerHostWidth()
  const { contentWidth, supportsColumns } = useAdaptiveLayout()
  const containerRef = useRef<ViewRef | null>(null)
  const [measuredWidth, setMeasuredWidth] = useState<number>(0)
  // The native layout is committed after React. A panel's size may change even
  // when the hosting controller stays the same (e.g. collapsing the sidebar).
  // biome-ignore lint/correctness/useExhaustiveDependencies: panel geometry explicitly invalidates the native measurement.
  useLayoutEffect(() => {
    const measure = () => {
      const frameWidth = containerRef.current?.getFrame().width ?? 0
      if (Number.isFinite(frameWidth) && frameWidth > 0) {
        setMeasuredWidth((prev) => (Math.abs(prev - frameWidth) > 0.5 ? frameWidth : prev))
      }
    }
    measure()
    const frame = requestAnimationFrame(measure)
    return () => cancelAnimationFrame(frame)
  }, [hostWidth, contentWidth, supportsColumns])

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

  const targetRange = useMemo(
    () => chartRangeFor(points, simulatedPoints, liquidityFloor),
    [points, simulatedPoints, liquidityFloor],
  )
  const [zoomFrame, setZoomFrameState] = useState<ZoomFrame | null>(null)
  const zoomFrameRef = useRef<ZoomFrame | null>(null)
  const zoomRafRef = useRef<number | null>(null)

  const applyZoomFrame = useCallback((frame: ZoomFrame | null) => {
    zoomFrameRef.current = frame
    setZoomFrameState(frame)
  }, [])

  const cancelHorizonZoom = useCallback(() => {
    if (zoomRafRef.current !== null) {
      cancelAnimationFrame(zoomRafRef.current)
      zoomRafRef.current = null
    }
  }, [])

  const geometry = useMemo(() => {
    const viewPoints = zoomFrame?.sourcePoints ?? points
    const viewSimulatedPoints = zoomFrame?.sourceSimulatedPoints ?? simulatedPoints
    const { minVal, maxVal } = zoomFrame?.range ?? targetRange
    const span = Math.max(1, maxVal - minVal)
    const count = viewPoints.length
    const windowDays = zoomFrame?.windowDays ?? Math.max(1, count - 1)
    const rightEdge = PAD_X + plotW

    const xAt = (idx: number): number => {
      if (count <= 1) return PAD_X + plotW / 2
      return PAD_X + (idx / Math.max(1, windowDays)) * plotW
    }

    const yAt = (val: number): number => {
      const normalized = (val - minVal) / span
      return PAD_TOP + plotH - normalized * plotH
    }

    const realCoords = clipCoordsToRight(
      viewPoints.map((pt, i) => ({
        x: xAt(i),
        y: yAt(pt.total),
      })),
      rightEdge,
    )

    const realLinePath =
      realCoords.length === 0
        ? `M ${PAD_X.toFixed(1)} ${(PAD_TOP + plotH / 2).toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${(PAD_TOP + plotH / 2).toFixed(1)}`
        : realCoords.length === 1
          ? `M ${PAD_X.toFixed(1)} ${realCoords[0]!.y.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${realCoords[0]!.y.toFixed(1)}`
          : buildPolylinePath(decimateCoordsByXColumn(realCoords, plotW))

    const areaBaselineY = clampNumber(
      minVal < 0 && maxVal > 0 ? yAt(0) : PAD_TOP + plotH,
      PAD_TOP,
      PAD_TOP + plotH,
    )

    let simCoords: { x: number; y: number }[] = []
    let simLinePath = ''
    if (viewSimulatedPoints && viewSimulatedPoints.length > 0) {
      const simCount = viewSimulatedPoints.length
      simCoords = clipCoordsToRight(
        viewSimulatedPoints.map((pt, i) => ({
          x: simCount <= 1 ? PAD_X + plotW / 2 : PAD_X + (i / Math.max(1, windowDays)) * plotW,
          y: yAt(pt.total),
        })),
        rightEdge,
      )
      simLinePath =
        simCoords.length === 1
          ? `M ${PAD_X.toFixed(1)} ${simCoords[0]!.y.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${simCoords[0]!.y.toFixed(1)}`
          : buildPolylinePath(decimateCoordsByXColumn(simCoords, plotW))
    }

    const areaCoords = foregroundSimulation ? simCoords : realCoords
    const foregroundPath = foregroundSimulation ? simLinePath : realLinePath
    const referencePath = foregroundSimulation ? realLinePath : simLinePath
    const areaPath =
      areaCoords.length >= 2
        ? `${foregroundPath} L ${areaCoords[areaCoords.length - 1]!.x.toFixed(1)} ${areaBaselineY.toFixed(1)} L ${areaCoords[0]!.x.toFixed(1)} ${areaBaselineY.toFixed(1)} Z`
        : ''
    // Range padding alone can cross zero on a long horizon, crowding the floor label.
    const showZeroLine =
      !capital &&
      minVal < 0 &&
      maxVal > 0 &&
      (minimumIndex === undefined ||
        viewPoints.some((point) => point.total < 0) ||
        viewSimulatedPoints?.some((point) => point.total < 0))
    const zeroY = showZeroLine ? yAt(0) : 0

    const showFloorLine = Number.isFinite(liquidityFloor) && liquidityFloor > 0
    const floorY = showFloorLine ? clampNumber(yAt(liquidityFloor), PAD_TOP, PAD_TOP + plotH) : 0

    const gridYs = [0.25, 0.5, 0.75].map((ratio) => PAD_TOP + plotH * ratio)

    return {
      minVal,
      maxVal,
      realCoords,
      foregroundPath,
      referencePath,
      areaPath,
      riskY:
        (foregroundSimulation || minimumIndex !== undefined) &&
        !capital &&
        (foregroundSimulation ? viewSimulatedPoints : viewPoints)?.some(
          (p) => p.total < Math.max(0, liquidityFloor),
        )
          ? clampNumber(yAt(Math.max(0, liquidityFloor)), 0, PAD_TOP + plotH)
          : null,
      simCoords,
      showZeroLine,
      zeroY,
      showFloorLine,
      floorY,
      gridYs,
    }
  }, [
    points,
    simulatedPoints,
    liquidityFloor,
    plotW,
    plotH,
    targetRange,
    zoomFrame,
    foregroundSimulation,
    minimumIndex,
    capital,
  ])

  const floorLabelTop = clampNumber(geometry.floorY - 20, 0, chartHeight - 22)
  const annotations = useMemo(() => {
    if (!scenarioOverlay || zoomFrame) return null
    const reserved = []
    if (geometry.showFloorLine)
      reserved.push({ left: PAD_X, top: floorLabelTop, width: FLOOR_LABEL_WIDTH, height: 22 })
    if (geometry.showZeroLine)
      reserved.push({ left: PAD_X, top: geometry.zeroY - 17, width: 24, height: 18 })
    return chartAnnotations(
      scenarioOverlay,
      points,
      geometry.realCoords,
      geometry.simCoords,
      chartWidth,
      chartHeight,
      reserved,
    )
  }, [scenarioOverlay, zoomFrame, geometry, points, chartWidth, chartHeight, floorLabelTop])
  const annotationsRef = useRef(annotations)
  annotationsRef.current = annotations
  const minimum =
    !zoomFrame && minimumIndex !== undefined ? geometry.realCoords[minimumIndex] : undefined
  const minimumColor =
    minimum && geometry.riskY !== null && minimum.y > geometry.riskY
      ? colors.error
      : colors.positive
  const stripTargets = useMemo(
    () =>
      chartStripTargets(
        points.length,
        STRIP_COUNT,
        (i) => {
          if (
            minimum &&
            minimumIndex !== undefined &&
            Math.floor((minimum.x * STRIP_COUNT) / chartWidth) === i
          )
            return { index: minimumIndex, label: 'Mínimo proyectado' }
          return stripMarker(annotations, i, chartWidth)
        },
        minimumIndex !== undefined ? { width: chartWidth, padding: PAD_X } : undefined,
      ),
    [points.length, annotations, chartWidth, minimum, minimumIndex],
  )
  const stripTargetsRef = useRef(stripTargets)
  stripTargetsRef.current = stripTargets

  const scrubGuideRef = useRef<ViewRef | null>(null)
  const light = useRef<ChartLightHandle | null>(null)
  const preview = useRef<{ pinned: number | null; lastCue: number } | null>(null)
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
  const hapticCuesRef = useRef(hapticCues)
  const targetRangeRef = useRef(targetRange)
  pointsRef.current = points
  simPointsRef.current = simulatedPoints
  geometryRef.current = geometry
  plotWRef.current = plotW
  onScrubChangeRef.current = onScrubChange
  hapticCuesRef.current = hapticCues
  targetRangeRef.current = targetRange

  const activeIdxRef = useRef<number | null>(null)

  const applyScrubIndex = useCallback((nextIndex: number | null, cue = true) => {
    // Indices address the target series; while the horizon zoom interpolates
    // between series those indices do not map to the drawn coordinates yet.
    if (zoomFrameRef.current !== null) return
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

    const previousIndex = activeIdxRef.current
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
    if (cue && hapticCuesRef.current) {
      if (previousIndex === null) hapticImpact('light')
      else if (previousIndex !== clamped) hapticSelection()
    }
  }, [])

  useImperativeHandle(ref, () => ({ select: applyScrubIndex }), [applyScrubIndex])

  // biome-ignore lint/correctness/useExhaustiveDependencies: these deps are deliberate reset triggers for the scrub state
  useEffect(() => {
    const hadActiveScrub = activeIdxRef.current !== null
    preview.current = null
    light.current?.clear()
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
    previewOnDrag,
    horizonDays,
    colors,
    chartWidth,
    chartHeight,
  ])

  // Switching horizon is a zoom over the same line, anchored at its start
  // (today): the day window expands or contracts while the Y range morphs to
  // the target horizon's, so the curve slides instead of snapping. The frame
  // at progress 0 is applied in the layout effect, before paint, so the new
  // slice never flashes unzoomed. Declared before the snapshot updater below
  // so a horizon change reads the previous series/range first.
  const prevHorizonRef = useRef(horizonDays)
  const prevPointsRef = useRef(points)
  const prevSimulatedRef = useRef(simulatedPoints)
  const prevRangeRef = useRef(targetRange)
  const prevSpanRef = useRef(Math.max(1, points.length - 1))

  useLayoutEffect(() => {
    if (prevHorizonRef.current === horizonDays) return
    prevHorizonRef.current = horizonDays
    cancelHorizonZoom()

    const targetPoints = pointsRef.current
    const targetSimulated = simPointsRef.current
    const toSpanDays = Math.max(1, targetPoints.length - 1)
    const activeFrame = zoomFrameRef.current
    const fromPoints = activeFrame?.sourcePoints ?? prevPointsRef.current
    const fromSimulated = activeFrame?.sourceSimulatedPoints ?? prevSimulatedRef.current
    const fromSpanDays = activeFrame?.windowDays ?? prevSpanRef.current
    const fromRange = activeFrame?.range ?? prevRangeRef.current
    const toRange = targetRangeRef.current

    if (reducedMotion || targetPoints.length < 2 || Math.abs(toSpanDays - fromSpanDays) < 1) {
      applyZoomFrame(null)
      return
    }

    const targetStart = targetPoints[0]?.dateISO
    const sourcePoints =
      fromPoints.length >= targetPoints.length && fromPoints[0]?.dateISO === targetStart
        ? fromPoints
        : targetPoints
    let sourceSimulatedPoints: readonly DailyProjectionPoint[] | null = null
    if (targetSimulated && targetSimulated.length > 0) {
      const simStart = targetSimulated[0]?.dateISO
      sourceSimulatedPoints =
        fromSimulated &&
        fromSimulated.length >= targetSimulated.length &&
        fromSimulated[0]?.dateISO === simStart
          ? fromSimulated
          : targetSimulated
    }

    const durationMs = Math.max(1, motion.surfaceEnter * 1000)
    const startTime = Date.now()
    const frameAt = (progress: number): ZoomFrame => ({
      windowDays: zoomWindowDays(fromSpanDays, toSpanDays, progress),
      range: lerpChartRange(fromRange, toRange, progress),
      sourcePoints,
      sourceSimulatedPoints,
    })
    const step = () => {
      const progress = Math.min(1, (Date.now() - startTime) / durationMs)
      if (progress >= 1) {
        zoomRafRef.current = null
        applyZoomFrame(null)
        return
      }
      applyZoomFrame(frameAt(progress))
      zoomRafRef.current = requestAnimationFrame(step)
    }
    applyZoomFrame(frameAt(0))
    zoomRafRef.current = requestAnimationFrame(step)
  }, [horizonDays, applyZoomFrame, cancelHorizonZoom, motion.surfaceEnter, reducedMotion])

  useLayoutEffect(() => {
    prevPointsRef.current = points
    prevSimulatedRef.current = simulatedPoints
    prevRangeRef.current = targetRange
    prevSpanRef.current = Math.max(1, points.length - 1)
  }, [points, simulatedPoints, targetRange])

  useEffect(() => cancelHorizonZoom, [cancelHorizonZoom])

  const [panGesture, setPanGesture] = useState(createPanGesture)
  const panRecreateRef = useRef(0)
  const panRecognizers = useMemo(() => [panGesture], [panGesture])

  const [stripRecognizers, setStripRecognizers] = useState(createTapGestures)
  const stripRecreateRef = useRef(0)
  const stripGestureLists = useMemo(() => stripRecognizers.map((rec) => [rec]), [stripRecognizers])
  const handleStripSelect = useCallback(
    (pointIndex: number) => applyScrubIndex(pointIndex),
    [applyScrubIndex],
  )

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
        if (previewOnDrag) {
          return (
            !zoomFrameRef.current && pointsRef.current.length > 1 && Math.abs(t.x) > Math.abs(t.y)
          )
        }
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
          const x = recognizer.locationInAttachedView().x
          if (!Number.isFinite(x)) return
          const nextIdx = chartScrubIndex(x, PAD_X, plotWRef.current, pts.length)
          const previous = activeIdxRef.current
          if (previewOnDrag) {
            if (recognizer.state === GestureRecognizerState.Began) {
              preview.current = { pinned: previous, lastCue: performance.now() }
              if (hapticCuesRef.current) hapticImpact('light')
            }
            const drag = preview.current
            if (!drag) return
            light.current?.move(x, plotWRef.current + PAD_X * 2)
            if (nextIdx === previous) return
            // Keep the tactile cooldown even when visual motion is disabled.
            if (hapticCuesRef.current && previous !== null) {
              const now = performance.now()
              if (
                now - drag.lastCue >= baseMotion.stateChange * 1000 &&
                crossesLandmark(pts, previous, nextIdx, minimumIndex)
              ) {
                drag.lastCue = now
                hapticSelection()
              }
            }
          }
          if (nextIdx !== previous) {
            applyScrubIndex(nextIdx, !previewOnDrag)
          }
          return
        }

        if (previewOnDrag) {
          const drag = preview.current
          if (!drag) return
          preview.current = null
          light.current?.clear()
          if (activeIdxRef.current !== drag.pinned) applyScrubIndex(drag.pinned, false)
          return
        }
        if (
          (recognizer.state === GestureRecognizerState.Ended && annotationsRef.current !== null) ||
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
          const targetIdx = stripTargetsRef.current[stripIndex].index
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
  }, [panGesture, stripRecognizers, applyScrubIndex, previewOnDrag, minimumIndex])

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
  const xAxisLabelsSource = zoomFrame?.sourcePoints ?? points
  const isZooming = zoomFrame !== null
  const rawLabelWindowDays = zoomFrame?.windowDays ?? Math.max(0, xAxisLabelsSource.length - 1)
  // Bucket the zoom window (10-day steps) so the axis labels only recompute
  // a few times during the horizon animation instead of formatting dates on
  // every rAF frame; outside a zoom the window is exact, as before.
  const labelWindowDays = isZooming
    ? Math.max(1, Math.round(rawLabelWindowDays / 10) * 10)
    : rawLabelWindowDays
  const xAxisLabels = useMemo(() => {
    const sourcePoints = xAxisLabelsSource
    if (sourcePoints.length === 0) return []
    const windowDays = labelWindowDays
    const targetCount = windowDays < 180 ? 4 : 5
    if (sourcePoints.length <= targetCount && !isZooming) {
      return sourcePoints.map((p) => formatSpanishDate(p.dateISO, 'short'))
    }
    const labels: string[] = []
    let lastDateISO: string | null = null
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.min(
        sourcePoints.length - 1,
        Math.round((i / (targetCount - 1)) * windowDays),
      )
      const pt = sourcePoints[idx]
      if (pt && pt.dateISO !== lastDateISO) {
        lastDateISO = pt.dateISO
        labels.push(formatSpanishDate(pt.dateISO, 'short'))
      }
    }
    return labels
  }, [xAxisLabelsSource, labelWindowDays, isZooming])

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
            <Rect
              x={0}
              y={0}
              width={chartWidth}
              height={chartHeight}
              color={
                backdropColor ?? (scenarioOverlay ? colors.surfaceContainerLowest : colors.surface)
              }
            />
            {geometry.gridYs.map((gy) => (
              <Path
                key={`grid-${gy}`}
                path={`M ${PAD_X.toFixed(1)} ${gy.toFixed(1)} L ${(PAD_X + plotW).toFixed(1)} ${gy.toFixed(1)}`}
                style="stroke"
                strokeWidth={1}
                color={colors.outlineVariant}
                opacity={backdropColor ? 0.25 : 0.7}
              />
            ))}
          </Group>

          {annotations?.band ? (
            <Group>
              <Rect
                {...annotations.band}
                y={PAD_TOP}
                height={plotH}
                color={colors.warning}
                opacity={0.12}
              />
              {[annotations.band.x, annotations.band.x + annotations.band.width].map((x) => (
                <Path
                  key={x}
                  path={`M ${x} ${PAD_TOP} L ${x} ${PAD_TOP + plotH}`}
                  style="stroke"
                  strokeWidth={1}
                  color={colors.warning}
                  opacity={0.65}
                >
                  <DashPathEffect intervals={[3, 4]} />
                </Path>
              ))}
            </Group>
          ) : null}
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
              {!scenarioOverlay ? (
                <TgfxText
                  x={PAD_X + 4}
                  y={
                    minimumIndex !== undefined && geometry.floorY > chartHeight / 2
                      ? geometry.floorY + 14
                      : Math.max(12, geometry.floorY - 5)
                  }
                  text={`Colchón ${formatCOP(liquidityFloor, { compact: true })}`}
                  color={colors.onWarningContainer}
                  fontSize={10}
                />
              ) : null}
            </Group>
          ) : null}

          {geometry.areaPath !== '' ? (
            <Path path={geometry.areaPath} style="fill">
              <LinearGradient
                start={{ x: 0, y: PAD_TOP }}
                end={{ x: 0, y: PAD_TOP + plotH }}
                colors={[`${colors.positive}29`, `${colors.positive}00`]}
              />
            </Path>
          ) : null}

          {geometry.referencePath !== '' ? (
            <Path
              path={geometry.referencePath}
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
            path={geometry.foregroundPath}
            style="stroke"
            strokeWidth={2.5}
            strokeCap="round"
            strokeJoin="round"
            color={colors.positive}
          />
          {geometry.riskY !== null ? (
            <Group
              clip={{
                x: 0,
                y: geometry.riskY,
                width: chartWidth,
                height: chartHeight - geometry.riskY,
              }}
            >
              <Path
                path={geometry.foregroundPath}
                style="stroke"
                strokeWidth={2.5}
                strokeJoin="round"
                color={colors.error}
              />
            </Group>
          ) : null}
          {minimum ? (
            <Group>
              <Circle cx={minimum.x} cy={minimum.y} r={6} color={minimumColor} />
              <Circle cx={minimum.x} cy={minimum.y} r={3} color={backdropColor ?? colors.surface} />
            </Group>
          ) : null}
          {annotations?.markers.map(({ x, y, tone, base, dateISO }) => {
            const color =
              tone === 'danger'
                ? colors.error
                : base || tone === 'neutral'
                  ? colors.onSurfaceVariant
                  : colors.positive
            return (
              <Group key={`${dateISO}-${base ? 'base' : 'scenario'}`}>
                <Circle cx={x} cy={y} r={5} color={base ? color : colors.surface} />
                <Circle cx={x} cy={y} r={3} color={base ? colors.surface : color} />
              </Group>
            )
          })}
        </Canvas>
        {previewOnDrag && <ChartLight ref={light} tab="plan" />}
        {scenarioOverlay && geometry.showFloorLine ? (
          <View
            isUserInteractionEnabled={false}
            layout={{
              position: 'absolute',
              left: PAD_X,
              top: floorLabelTop,
              height: 22,
              paddingHorizontal: spacing.sm,
              justifyContent: 'center',
              maxWidth: FLOOR_LABEL_WIDTH,
            }}
            style={{ cornerRadius: radii.sm, background: colors.warningContainer }}
          >
            <NativeText
              {...typography.labelSm}
              color={colors.onWarningContainer}
              numberOfLines={1}
            >{`Colchón ${formatCOP(liquidityFloor, { compact: true })}`}</NativeText>
          </View>
        ) : null}
        {annotations?.duration ? (
          <View
            isUserInteractionEnabled={false}
            layout={{ position: 'absolute', ...annotations.duration.box, justifyContent: 'center' }}
            style={{ cornerRadius: radii.sm, background: colors.warningContainer }}
          >
            <NativeText
              {...typography.labelMd}
              color={colors.onWarningContainer}
              textAlign="center"
            >
              {annotations.duration.label}
            </NativeText>
          </View>
        ) : null}
        {annotations?.markers.map(({ box, label, tone, base, dateISO }) => {
          const neutral = base || tone === 'neutral'
          const background =
            tone === 'danger' ? colors.error : neutral ? colors.onSurface : colors.primary
          const color =
            tone === 'danger' ? colors.onError : neutral ? colors.surface : colors.onPrimary
          return (
            <View
              key={`${dateISO}-${base ? 'base' : 'scenario'}`}
              isUserInteractionEnabled={false}
              layout={{
                position: 'absolute',
                ...box,
                justifyContent: 'center',
                paddingHorizontal: spacing.xs,
              }}
              style={{ background, cornerRadius: radii.sm }}
            >
              <NativeText
                color={color}
                textAlign="center"
                numberOfLines={1}
                {...typography.labelSm}
              >
                {label}
              </NativeText>
            </View>
          )
        })}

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
            style={{
              background: foregroundSimulation ? colors.primary : colors.outline,
              cornerRadius: 3.5,
            }}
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
            style={{
              background: foregroundSimulation ? colors.outline : colors.primary,
              cornerRadius: 4.5,
            }}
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
            const { index: pointIndex, annotation, accessible } = stripTargets[idx]
            return (
              <AccessibleChartStrip
                // biome-ignore lint/suspicious/noArrayIndexKey: strips are fixed positional cells
                key={`strip-${idx}`}
                recognizers={recognizers}
                point={accessible ? points[pointIndex] : undefined}
                simulatedPoint={simulatedPoints?.[pointIndex]}
                annotation={annotation}
                capital={capital}
                index={pointIndex}
                onSelect={handleStripSelect}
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
