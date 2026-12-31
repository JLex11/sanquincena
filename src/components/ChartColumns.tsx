import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { columnIndexAt } from './chartScrub'
import { useAccessibility } from './ui/useAccessibility'

export function ChartColumns({
  count,
  indexAt = columnIndexAt,
  onSelect,
  onDrag,
  onRelease,
  children,
}: {
  count: number
  indexAt?: typeof columnIndexAt
  onSelect: (index: number) => void
  /** Native cursor movement can run between discrete column changes. */
  onDrag?: (x: number, width: number) => void
  onRelease?: () => void
  children: ReactNode
}) {
  const track = useRef<ViewRef | null>(null)
  const latest = useRef({ count, onSelect, indexAt, onDrag, onRelease })
  latest.current = { count, onSelect, indexAt, onDrag, onRelease }
  const pan = useMemo(() => {
    const gesture = new PanGestureRecognizer()
    let width = 0
    gesture.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.translation(view)
      return latest.current.count > 1 && Math.abs(x) > Math.abs(y)
    }
    gesture.onPan = (recognizer, view) => {
      const current = latest.current
      const state = recognizer.state
      if (state !== GestureRecognizerState.Began && state !== GestureRecognizerState.Changed) {
        if (width > 0) current.onRelease?.()
        width = 0
        return
      }
      if (state === GestureRecognizerState.Began || !width) width = view.getFrame().width
      const x = recognizer.locationInAttachedView().x
      const index = current.indexAt(x, width, current.count)
      if (index === null) return
      current.onDrag?.(x, width)
      current.onSelect(index)
    }
    return gesture
  }, [])
  useEffect(() => () => pan.dispose(), [pan])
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
