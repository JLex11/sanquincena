import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '../../theme/tokens'

export interface PressFeedbackOptions {
  /** Runs when the press ends inside the control. */
  onPress: () => void
  /** When false, the control ignores touches and shows no press state. */
  enabled?: boolean
  /** Scale applied while the control is held. */
  pressedScale?: number
  /** Movement in points that cancels the press, matching the tap tolerance. */
  allowableMovement?: number
  /** Lets the owner measure or animate the same view. */
  viewRef?: RefObject<ViewRef | null>
}

/**
 * Press-in feedback for tappable views.
 *
 * Tap recognizers only report a completed tap, so they cannot react while the
 * finger is down. A zero-duration long press reports the touch-down state and
 * keeps activation on release, which is how native controls feel.
 */
export function usePressFeedback({
  onPress,
  enabled = true,
  pressedScale = 0.97,
  allowableMovement = 10,
  viewRef: externalViewRef,
}: PressFeedbackOptions) {
  const { motion } = useTheme()
  const internalViewRef = useRef<ViewRef | null>(null)
  const viewRef = externalViewRef ?? internalViewRef
  const onPressRef = useRef(onPress)
  const enabledRef = useRef(enabled)
  onPressRef.current = onPress
  enabledRef.current = enabled

  const [gesture] = useState(() => {
    const recognizer = new LongPressGestureRecognizer()
    recognizer.minimumPressDuration = 0
    return recognizer
  })
  const gestureRecognizers = useMemo(() => (enabled ? [gesture] : undefined), [enabled, gesture])

  // biome-ignore lint/correctness/useExhaustiveDependencies: refs are read when the gesture fires.
  useEffect(() => {
    gesture.allowableMovement = allowableMovement
    gesture.isEnabled = enabled

    if (!enabled) {
      // A control can become disabled mid-press; restore it without waiting for a cancel event.
      viewRef.current?.setScale(1, 1, 1)
      return
    }

    gesture.onLongPress = (recognizer) => {
      const view = viewRef.current
      if (!view) return

      if (recognizer.state === GestureRecognizerState.Began) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(pressedScale, pressedScale, 1)
          })
          .startAnimation()
        return
      }

      if (recognizer.state === GestureRecognizerState.Changed) return

      view
        .animateSpring(motion.stateChange, 0.85, () => {
          view.setScale(1, 1, 1)
        })
        .startAnimation()

      if (recognizer.state === GestureRecognizerState.Ended && enabledRef.current) {
        onPressRef.current()
      }
    }
  }, [allowableMovement, enabled, gesture, motion.stateChange, pressedScale])

  useEffect(() => {
    return () => {
      gesture.dispose()
    }
  }, [gesture])

  return { viewRef, gestureRecognizers }
}
