import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { columnIndexAt } from './chartScrub'
import { registerSidebarExclusion } from './ui/sidebarGestureExclusion'
import { useAccessibility } from './ui/useAccessibility'

export function ChartColumns({
  count,
  indexAt = columnIndexAt,
  onSelect,
  children,
}: {
  count: number
  indexAt?: typeof columnIndexAt
  onSelect: (index: number) => void
  children: ReactNode
}) {
  const track = useRef<ViewRef | null>(null)
  const latest = useRef({ count, onSelect, indexAt })
  latest.current = { count, onSelect, indexAt }
  const pan = useMemo(() => {
    const gesture = new PanGestureRecognizer()
    gesture.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.translation(view)
      return latest.current.count > 1 && Math.abs(x) > Math.abs(y)
    }
    gesture.onPan = (recognizer, view) => {
      if (
        recognizer.state !== GestureRecognizerState.Began &&
        recognizer.state !== GestureRecognizerState.Changed
      )
        return
      const current = latest.current
      const index = current.indexAt(
        recognizer.locationInAttachedView().x,
        view.getFrame().width,
        current.count,
      )
      if (index !== null) current.onSelect(index)
    }
    return gesture
  }, [])
  useEffect(() => () => pan.dispose(), [pan])
  useEffect(() => registerSidebarExclusion(() => track.current), [])
  return (
    <View
      ref={track}
      isUserInteractionEnabled
      gestureRecognizers={[pan]}
      layout={{ flexDirection: 'row', width: '100%' }}
    >
      {children}
    </View>
  )
}

export function ChartColumn({
  weight = 1,
  label,
  id,
  onPress,
  children,
  height,
  gap,
}: {
  weight?: number
  label: string
  id: string
  onPress: () => void
  children: ReactNode
  height: number
  gap: number
}) {
  const ref = useRef<ViewRef | null>(null)
  const [tap] = useState(() => new TapGestureRecognizer())
  const gestures = useMemo(() => [tap], [tap])
  const action = useRef(onPress)
  action.current = onPress
  useEffect(() => {
    tap.onTap = () => action.current()
    return () => tap.dispose()
  }, [tap])
  useAccessibility(ref, label, 'button', true, false, onPress, id)
  return (
    <View
      ref={ref}
      isUserInteractionEnabled
      gestureRecognizers={gestures}
      layout={{ flex: weight, alignItems: 'center', justifyContent: 'flex-end', height, gap }}
    >
      {children}
    </View>
  )
}
