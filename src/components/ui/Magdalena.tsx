import { RiverLight } from 'app-riverlight'
import { Platform } from 'nitro-ui-core'
import { useNavigation } from 'nitro-ui-navigation'
import {
  type Animator,
  GestureRecognizerState,
  Image,
  PanGestureRecognizer,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import type { ImageView } from 'nitro-ui-renderer/hybrids'
import {
  createContext,
  createRef,
  Fragment,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import morning_hills from '../../assets/magdalena/morning_hills.png'
import morning_palms from '../../assets/magdalena/morning_palms.png'
import morning_river from '../../assets/magdalena/morning_river.png'
import morning_sky from '../../assets/magdalena/morning_sky.png'
import night_hills from '../../assets/magdalena/night_hills.png'
import night_palms from '../../assets/magdalena/night_palms.png'
import night_river from '../../assets/magdalena/night_river.png'
import night_sky from '../../assets/magdalena/night_sky.png'
import sunset_hills from '../../assets/magdalena/sunset_hills.png'
import sunset_palms from '../../assets/magdalena/sunset_palms.png'
import sunset_river from '../../assets/magdalena/sunset_river.png'
import sunset_sky from '../../assets/magdalena/sunset_sky.png'
import { useTheme } from '../../theme/tokens'
import { useAdaptiveLayout } from './Adaptive'
import { MovementLight } from './MovementLight'
import {
  cameraFromLayer,
  cameraPosition,
  daylight,
  horizonShift,
  planeGeometry,
  type RiverTab,
  riverRelease,
  riverScroll,
  stops,
} from './magdalenaScene'

const scenes = {
  morning: {
    sky: morning_sky,
    hills: morning_hills,
    river: morning_river,
    palms: morning_palms,
    zenith: '#89CBD9',
    horizon: '#F8F6C8',
    light: '#FFDF93',
    shade: '#69CDB9',
  },
  sunset: {
    sky: sunset_sky,
    hills: sunset_hills,
    river: sunset_river,
    palms: sunset_palms,
    zenith: '#E9A698',
    horizon: '#FEE4A1',
    light: '#FFB153',
    shade: '#EE8257',
  },
  night: {
    sky: night_sky,
    hills: night_hills,
    river: night_river,
    palms: night_palms,
    zenith: '#041527',
    horizon: '#375A80',
    light: '#B6C9FF',
    shade: '#637BCC',
  },
}
type Scene = (typeof scenes)[keyof typeof scenes]
type CameraSample = { position: number; shift: number; dragged: boolean; dockBottom?: number }
type CameraMove = {
  from: number
  to: number
  start: number
  duration: number
  source: number
  previous?: RefObject<CameraSample | null>
  sample?: RefObject<CameraSample | null>
}
const initialMove: CameraMove = { from: 0, to: 0, start: 0, duration: 0, source: 0 }
function travelSeconds(distance: number, motion: ReturnType<typeof useTheme>['motion']) {
  return motion.selectionSlide + (motion.sharedElement * Math.sqrt(Math.abs(distance))) / 2
}
const TravelContext = createContext(initialMove)
const HeroesContext = createContext<(ViewRef | null)[]>([])
type ScrollChannel = {
  depth: number
  apply?: (depth: number) => void
  onRestChange?: () => void
  previewing?: boolean
  trackChart?: (offset: number | null) => void
}
const ScrollContext = createContext<ScrollChannel[]>([])
const LightContext = createContext<Scene>(scenes.morning)
const SelectContext = createContext<RefObject<(index: number) => void>>({ current: () => {} })

export function MagdalenaCamera({
  index,
  children,
  onSelect,
}: {
  index: number
  children: ReactNode
  onSelect: (index: number) => void
}) {
  const { scheme, motion } = useTheme()
  const heroes = useRef<(ViewRef | null)[]>([])
  const channels = useMemo(() => [{ depth: 0 }, { depth: 0 }, { depth: 0 }], [])
  const select = useRef(onSelect)
  useLayoutEffect(() => {
    select.current = onSelect
  }, [onSelect])
  const [time, setTime] = useState(() => new Date())
  useEffect(() => {
    const next = new Date(time)
    next.setHours(time.getHours() < 15 ? 15 : 24, 0, 0, 0)
    const timer = setTimeout(() => setTime(new Date()), Math.max(0, next.getTime() - Date.now()))
    return () => clearTimeout(timer)
  }, [time])
  const [move, setMove] = useState<CameraMove>(() => ({
    ...initialMove,
    from: index,
    to: index,
    sample: createRef<CameraSample>(),
  }))
  if (move.to !== index) {
    const start = performance.now()
    const from = move.duration
      ? cameraPosition(move.from, move.to, (start - move.start) / move.duration)
      : move.to
    const duration = 1000 * travelSeconds(index - from, motion)
    setMove({
      from,
      to: index,
      start,
      duration,
      source: move.to,
      previous: move.sample,
      sample: createRef<CameraSample>(),
    })
  }
  return (
    <LightContext.Provider value={scenes[daylight(scheme === 'dark', time.getHours())]}>
      <HeroesContext.Provider value={heroes.current}>
        <SelectContext.Provider value={select}>
          <ScrollContext.Provider value={channels}>
            <TravelContext.Provider value={move}>{children}</TravelContext.Provider>
          </ScrollContext.Provider>
        </SelectContext.Provider>
      </HeroesContext.Provider>
    </LightContext.Provider>
  )
}

export function useChartReflection(tab: 'hoy' | 'plan') {
  const channel = useContext(ScrollContext)[stops[tab]]
  const { light } = useContext(LightContext)
  return { channel, light }
}

export function useMagdalenaEnabled() {
  const { isCompactPortrait, adaptive, width } = useAdaptiveLayout()
  return !adaptive && isCompactPortrait && width > 0
}

function useLandscapeHeight() {
  const { width, usableHeight } = useAdaptiveLayout()
  return Math.min((width * 219) / 390, usableHeight * 0.28)
}

export function useMagdalenaScroll(tab: Exclude<RiverTab, 'asistente'>, enabled: boolean) {
  const channel = useContext(ScrollContext)[stops[tab]]
  const { light } = useContext(LightContext)
  const { reducedMotion } = useTheme()
  const height = useLandscapeHeight()
  const glow = useRef<ViewRef>(null)
  const offset = useRef(0)
  const onOffset = useCallback(
    (y: number) => {
      if (!channel) return
      const previous = offset.current
      offset.current = y
      if (y >= 2 * height && previous >= 2 * height && channel.depth === 1) return
      const { depth, glow: opacity } = riverScroll(y, height)
      if (glow.current) glow.current.opacity = opacity
      const next = reducedMotion ? 0 : depth
      if (next === channel.depth) return
      const crossedTop = next === 0 || channel.depth === 0
      channel.depth = next
      if (crossedTop) channel.onRestChange?.()
      channel.apply?.(next)
    },
    [channel, height, reducedMotion],
  )
  useLayoutEffect(() => {
    onOffset(enabled ? offset.current : 0)
    return () => {
      if (channel) {
        channel.depth = 0
        channel.apply?.(0)
      }
    }
  }, [channel, enabled, onOffset])
  return enabled && channel ? { light, glow, onOffset } : undefined
}

/** Earliest time for optional CPU work, never a gate on interaction. */
export function useMagdalenaTravelEnd(tab: RiverTab) {
  const move = useContext(TravelContext)
  const enabled = useMagdalenaEnabled()
  const { reducedMotion } = useTheme()
  return enabled && !reducedMotion && move.to === stops[tab] ? move.start + move.duration : 0
}

const planes = ['sky', 'hills', 'river', 'palms'] as const

/** Start the same original-size requests RiverLayers will join during layout. */
export function usePrepareMagdalena(initialized: boolean) {
  const enabled = useMagdalenaEnabled()
  const { scheme } = useTheme()
  useLayoutEffect(() => {
    if (!initialized || !enabled || Platform.OS !== 'android') return
    const scene = scenes[daylight(scheme === 'dark', new Date().getHours())]
    for (const plane of planes) {
      // A failed warmup leaves the loader free to retry when the image appears.
      void scene[plane].loadImage().catch(() => {})
    }
  }, [enabled, initialized, scheme])
}

type ChatDock = {
  scene: RefObject<ViewRef | null>
  list: RefObject<ViewRef | null>
  height: number
}

// Only the focused, fully expanded landscape owns an ambient drawing.
// Vertical scroll crosses this boundary twice, without per-frame bridge calls.
function useRiverLight(stop: number, active: boolean) {
  const target = useRef<ViewRef>(null)
  const onDrag = useRef<(moving: boolean) => void>(undefined)
  const channel = useContext(ScrollContext)[stop]
  const night = useContext(LightContext) === scenes.night
  const navigation = useNavigation()
  useLayoutEffect(() => {
    const host = target.current
    if (!active || !host) return
    let moving = false
    let light: RiverLight | undefined
    const clear = () => {
      light?.detach(host)
      light = undefined
    }
    const sync = () => {
      if (moving || channel?.depth || channel?.previewing || !navigation.isFocused()) return clear()
      if (light) return
      light = new RiverLight()
      light.attach(host, stop, night)
    }
    onDrag.current = (value) => {
      moving = value
      sync()
    }
    if (channel) channel.onRestChange = sync
    const focus = navigation.addListener('focus', sync)
    const blur = navigation.addListener('blur', clear)
    sync()
    return () => {
      focus()
      blur()
      onDrag.current = undefined
      if (channel?.onRestChange === sync) channel.onRestChange = undefined
      clear()
    }
  }, [active, channel, navigation, night, stop])
  return { target, onDrag }
}

function useCameraLayers(
  tab: RiverTab,
  width: number,
  move: CameraMove | null,
  cap: number,
  dock?: ChatDock,
  heading?: RefObject<ViewRef | null>,
) {
  const heroes = useContext(HeroesContext)
  const { motion, reducedMotion, spacing } = useTheme()
  const select = useContext(SelectContext)
  const recognizers = useMemo(() => [new PanGestureRecognizer()], [])
  const stop = stops[tab]
  const { target, onDrag } = useRiverLight(stop, !!move && !dock && !reducedMotion)
  const layers = useMemo(
    () =>
      planes.map((plane) => ({
        plane,
        ref: createRef<ImageView>(),
        ...planeGeometry(plane, width),
      })),
    [width],
  )
  const reflection = useMemo(() => createRef<ViewRef>(), [])
  const horizon = useRef<ViewRef>(null)
  const rim = useRef<ViewRef>(null)
  const sky = layers[0]!
  useLayoutEffect(() => {
    const view = sky.ref.current
    if (!view || !move || width <= 0) return
    const elapsed = Math.max(0, performance.now() - move.start)
    // One native animator owns every translation, including the light on the rim.
    const scene = dock?.scene.current
    const list = dock?.list.current
    const content = heading?.current
    const sampled = move.sample?.current ?? move.previous?.current
    const sourceHeight = sampled?.dockBottom ?? heroes[move.source]?.getFrame().height ?? 0
    const drop = dock ? Math.max(0, sourceHeight + (sampled?.shift ?? 0) - dock.height) : 0
    const shift =
      !dock && Platform.OS === 'android'
        ? horizonShift(sourceHeight, heroes[stop]?.getFrame().height ?? 0, sampled?.shift ?? 0, cap)
        : 0
    const place = (offset: number, y = 0, lift = 0) => {
      for (const layer of layers) layer.ref.current?.setTranslation(offset * layer.stride, y, 0)
      if (shift || y) {
        horizon.current?.setTranslation(0, y, 0)
        rim.current?.setTranslation(0, y, 0)
      }
      reflection.current?.setTranslation(offset * sky.stride, 0, 0)
      // A small directional cue keeps amounts readable even across three stops.
      content?.setTranslation(Math.max(-1, Math.min(1, offset)) * spacing.sm, 0, 0)
      if (drop || lift) {
        scene?.setTranslation(0, lift, 0)
        list?.setTranslation(0, lift, 0)
      }
    }
    const foreground = layers[layers.length - 1]!
    const palms = foreground.ref.current
    if (!palms) return
    let animator: Animator | undefined
    const settle = (seconds: number, release: boolean) => {
      const curve = release ? motion.curve : motion.sharedElementCurve
      animator = view.animate(seconds, curve, () => place(0))
      animator.startAnimation()
    }
    if (!reducedMotion && elapsed < move.duration) {
      const u = elapsed / move.duration
      const position = sampled?.position ?? cameraPosition(move.from, stop, u)
      const remaining = sampled ? 1 : cameraPosition(1, 0, u)
      const distance = Math.abs(stop - position)
      if (distance || shift || drop) {
        place(stop - position, shift * remaining, drop * remaining)
        const seconds = sampled?.dragged
          ? motion.stateChange + motion.surfaceEnter * Math.min(1, distance)
          : Math.min(travelSeconds(distance, motion), (move.duration - elapsed) / 1000)
        settle(seconds, !!sampled?.dragged)
      }
    }

    const pan = recognizers[0]!
    pan.maximumNumberOfTouches = 1
    pan.gestureRecognizerShouldBegin = (r, v) => {
      const delta = r.translation(v)
      const initialX = r.locationInAttachedView().x - delta.x
      if (initialX < spacing.xl || initialX > width - spacing.xl) return false
      const direction = delta.x || delta.y ? delta : r.velocity(v)
      return Math.abs(direction.x) > 1.5 * Math.abs(direction.y)
    }
    // Read the current native pose once. Subsequent touch events only move
    // the four strips and light, without scheduling renders of the tab tree.
    let drag: { origin: number; y: number; lift: number } | undefined
    let dragged = false
    pan.onPan = (r, v) => {
      const state = r.state
      const { x, y } = r.translation(v)
      if (state === GestureRecognizerState.Began) {
        onDrag.current?.(true)
        const pose = palms.translation
        animator?.stopAnimation(true)
        animator = undefined
        drag = {
          origin: cameraFromLayer(stop, pose.x, foreground.stride),
          y: pose.y,
          lift: scene?.translation.y ?? 0,
        }
      }
      if (!drag) return
      if (state === GestureRecognizerState.Began || state === GestureRecognizerState.Changed) {
        if (!reducedMotion) {
          const position = cameraFromLayer(drag.origin, x, width)
          place(stop - position, drag.y, drag.lift)
        }
        return
      }
      const next =
        state === GestureRecognizerState.Ended
          ? riverRelease(tab, width, x, y, r.velocity(v).x)
          : undefined
      drag = undefined
      if (next !== undefined) {
        dragged = true
        select.current(next)
      } else if (!reducedMotion) {
        settle(motion.selectionSlide, true)
        onDrag.current?.(false)
      }
    }
    return () => {
      pan.onPan = undefined
      pan.gestureRecognizerShouldBegin = undefined
      // At rest the strips, heading and list already have their final pose.
      // Avoid writing it back to every native view during the next tap.
      let needsReset = true
      if (move.sample && (Platform.OS === 'android' || dragged)) {
        const { x, y } = palms.translation
        const lift = scene?.translation.y ?? 0
        needsReset = Platform.OS !== 'android' || x !== 0 || y !== 0 || lift !== 0
        move.sample.current = {
          position: cameraFromLayer(stop, x, foreground.stride),
          shift: y,
          dragged,
          dockBottom: dock ? dock.height + lift : undefined,
        }
      }
      animator?.stopAnimation(true)
      if (needsReset) place(0)
    }
  }, [
    stop,
    move,
    layers,
    sky,
    reflection,
    reducedMotion,
    motion,
    dock,
    heading,
    heroes,
    cap,
    width,
    tab,
    spacing.xl,
    spacing.sm,
    select,
    recognizers,
    onDrag,
  ])
  useEffect(() => () => recognizers[0]?.dispose(), [recognizers])
  // Keep the native artwork and gesture bindings stable across focus changes.
  return useMemo(
    () => ({ layers, stop, reflection, sky, horizon, rim, recognizers, target }),
    [layers, stop, reflection, sky, recognizers, target],
  )
}

export function MagdalenaHero({
  tab,
  enabled,
  children,
}: {
  tab: RiverTab
  enabled: boolean
  children: ReactNode
}) {
  const { width } = useAdaptiveLayout()
  const height = useLandscapeHeight()
  const scene = useContext(LightContext)
  const heroes = useContext(HeroesContext)
  const heading = useRef<ViewRef>(null)
  const registerHero = useCallback(
    (view: ViewRef | null) => {
      heroes[stops[tab]] = view
    },
    [heroes, tab],
  )
  if (!enabled) return <>{children}</>
  return (
    <View ref={registerHero}>
      <View
        style={{
          background: {
            type: 'linear-gradient',
            colors: [scene.zenith, scene.horizon],
            start: { x: 0.5, y: 0 },
            end: { x: 0.5, y: 1 },
          },
        }}
      >
        <View ref={heading}>{children}</View>
      </View>
      <River tab={tab} width={width} height={height} heading={heading} />
    </View>
  )
}

export function MagdalenaChatHeader({ height, list }: { height: number; list: ChatDock['list'] }) {
  const { width } = useAdaptiveLayout()
  const ref = useRef<ViewRef>(null)
  const dock = useMemo(() => ({ scene: ref, list, height }), [list, height])
  const landscape = Math.max(height, useLandscapeHeight())
  return <River tab="asistente" width={width} height={landscape} dock={dock} />
}

type RiverProps = {
  tab: RiverTab
  width: number
  height: number
  dock?: ChatDock
  heading?: RefObject<ViewRef | null>
}

function River(props: RiverProps) {
  const move = useContext(TravelContext)
  return <RiverLayers {...props} move={move.to === stops[props.tab] ? move : null} />
}

const RiverLayers = memo(function RiverLayers({
  tab,
  width,
  height,
  dock,
  heading,
  move,
}: RiverProps & { move: CameraMove | null }) {
  const { radii, spacing } = useTheme()
  const cap = dock ? spacing.sm : radii.xl + spacing.xs
  const camera = useCameraLayers(tab, width, move, cap, dock, heading)
  return <Artwork camera={camera} width={width} height={height} cap={cap} dock={dock} />
})

function RimReflection({ stop, cap }: { stop: number; cap: number }) {
  const light = useContext(MovementLight)
  const active = useContext(TravelContext).to === stop
  const channel = useContext(ScrollContext)[stop]
  const scene = useContext(LightContext)
  const { motion, reducedMotion } = useTheme()
  const ref = useRef<ViewRef>(null)
  useLayoutEffect(() => {
    const view = ref.current
    if (!view || !light || !active || reducedMotion) return
    view.opacity = 0
    let fade: Animator | undefined
    const trackChart = (offset: number | null) => {
      if (!channel) return
      if (offset === null) {
        if (!channel.previewing) return
        channel.previewing = false
        channel.onRestChange?.()
        fade = view.animate(motion.surfaceExit, motion.curve, () => {
          view.opacity = 0
        })
        fade.startAnimation()
        return
      }
      if (channel.depth === 1) return
      if (!channel.previewing) {
        fade?.stopAnimation(true)
        // Only one source of moving light while exploring the chart.
        channel.previewing = true
        channel.onRestChange?.()
        view.opacity = 0.68
      }
      view.setTranslation(offset, 0, 0)
    }
    const illuminate = () => {
      if (channel?.depth === 1) return
      fade?.stopAnimation(true)
      if (channel?.previewing) {
        channel.previewing = false
        channel.onRestChange?.()
      }
      view.setTranslation(0, 0, 0)
      view.opacity = 1
      // Let the highlight outlast the sheet exit, then return to the ambient reflection.
      fade = view.animate(
        motion.surfaceEnter + motion.sharedElement,
        motion.sharedElementCurve,
        () => {
          view.opacity = 0
        },
      )
      fade.startAnimation(motion.surfaceEnter)
    }
    light.current = illuminate
    if (channel) channel.trackChart = trackChart
    return () => {
      if (channel?.trackChart === trackChart) {
        channel.trackChart = undefined
        channel.previewing = false
      }
      if (light.current === illuminate) light.current = null
      fade?.stopAnimation(true)
      view.opacity = 0
    }
  }, [active, channel, light, motion, reducedMotion])
  if (!light || !active || reducedMotion) return null
  return (
    <View
      ref={ref}
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: cap }}
      style={{
        background: {
          type: 'linear-gradient',
          colors: [`${scene.light}00`, `${scene.light}85`, `${scene.light}00`],
          start: { x: 0, y: 0.5 },
          end: { x: 1, y: 0.5 },
        },
      }}
    />
  )
}

const Artwork = memo(function Artwork({
  camera,
  width,
  height,
  cap,
  dock,
}: Pick<RiverProps, 'width' | 'height' | 'dock'> & {
  camera: ReturnType<typeof useCameraLayers>
  cap: number
}) {
  const { colors, spacing } = useTheme()
  const scene = useContext(LightContext)
  const { layers, stop, reflection, sky, horizon, rim, recognizers } = camera
  const channel = useContext(ScrollContext)[stop]
  // Keep scroll transforms on parents so they cannot overwrite a native
  // tab transition, even when a swipe starts during a vertical fling.
  const lifts = useMemo(
    () => ({
      sky: createRef<ViewRef>(),
      hills: createRef<ViewRef>(),
      river: createRef<ViewRef>(),
      horizon: createRef<ViewRef>(),
    }),
    [],
  )
  useLayoutEffect(() => {
    if (!channel) return
    const apply = (depth: number) => {
      const y = depth * height
      lifts.sky.current?.setTranslation(0, y * 0.12, 0)
      lifts.horizon.current?.setTranslation(0, y * 0.12, 0)
      lifts.hills.current?.setTranslation(0, y * 0.08, 0)
      lifts.river.current?.setTranslation(0, y * 0.035, 0)
    }
    channel.apply = apply
    apply(channel.depth)
    return () => {
      if (channel.apply === apply) channel.apply = undefined
    }
  }, [channel, height, lifts])
  const planeFrame = { position: 'absolute', top: 0, left: 0, right: 0, height } as const
  const river = (
    <View
      gestureRecognizers={recognizers}
      layout={{ height, overflow: 'hidden' }}
      style={{ background: scene.horizon }}
    >
      {layers.map((layer) => {
        const image = (
          <Image
            key={layer.plane}
            ref={layer.ref}
            image={scene[layer.plane]}
            decodeSize="original"
            resizeMode="stretch"
            isUserInteractionEnabled={false}
            layout={{
              position: 'absolute',
              left: -stop * layer.stride,
              top: 0,
              width: layer.width,
              height,
            }}
          />
        )
        if (layer.plane === 'palms' && !dock) {
          return (
            <Fragment key={layer.plane}>
              <View ref={camera.target} layout={planeFrame} isUserInteractionEnabled={false} />
              {image}
            </Fragment>
          )
        }
        if (!channel || layer.plane === 'palms') return image
        return (
          <View
            key={layer.plane}
            ref={lifts[layer.plane]}
            layout={planeFrame}
            isUserInteractionEnabled={false}
          >
            {image}
          </View>
        )
      })}
      <View ref={lifts.horizon} layout={planeFrame} isUserInteractionEnabled={false}>
        <View
          ref={horizon}
          layout={{ position: 'absolute', left: 0, right: 0, top: 0, height: spacing.xl }}
          style={{
            background: {
              type: 'linear-gradient',
              colors: [scene.horizon, `${scene.horizon}00`],
              start: { x: 0.5, y: 0 },
              end: { x: 0.5, y: 1 },
            },
          }}
        />
      </View>
      <View
        ref={rim}
        layout={{
          position: 'absolute',
          bottom: -cap * 2,
          left: 0,
          right: 0,
          height: cap * 3,
          overflow: 'hidden',
        }}
        style={{ cornerRadius: cap, background: colors.canvas }}
      >
        <View
          ref={reflection}
          layout={{
            position: 'absolute',
            top: 0,
            left: -stop * sky.stride,
            width: sky.width,
            height: cap,
          }}
          style={{
            background: {
              type: 'linear-gradient',
              colors: [`${scene.shade}31`, `${scene.light}60`, `${scene.shade}31`],
              start: { x: 0, y: 0.5 },
              end: { x: 1, y: 0.5 },
            },
          }}
        />
        {!dock && <RimReflection cap={cap} stop={stop} />}
        <View
          layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: cap }}
          style={{
            background: {
              type: 'linear-gradient',
              colors: [`${colors.canvas}00`, colors.canvas],
              start: { x: 0.5, y: 0 },
              end: { x: 0.5, y: 1 },
            },
          }}
        />
      </View>
    </View>
  )
  if (!dock) return river
  // Crop the panorama above the viewport as the chat rises. Its scale stays
  // identical to the outgoing tab and the list never has to be remeasured.
  const skyHeight = width
  return (
    <View
      ref={dock.scene}
      layout={{ position: 'absolute', left: 0, right: 0, top: dock.height - height - skyHeight }}
    >
      <View
        layout={{ height: skyHeight }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: [scene.zenith, scene.horizon],
            start: { x: 0.5, y: 0 },
            end: { x: 0.5, y: 1 },
          },
        }}
      />
      {river}
    </View>
  )
})
