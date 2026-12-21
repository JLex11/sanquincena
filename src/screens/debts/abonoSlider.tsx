import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { sliderAmount, THUMB_SIZE } from '../../components/ui/amountSliderMath'
import { registerSidebarExclusion } from '../../components/ui/sidebarGestureExclusion'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import { abonoCrossesMilestone } from './abonoSimulation'

/**
 * Compact slider for the extra-payment panel: a fixed zero..maximum range
 * whose reference mark sits at zero. `AmountSlider` cannot anchor its
 * reference marker there, so this one keeps the same gestures (horizontal
 * pan, tap on the mark to restore) with the shared drag math.
 */
export function AbonoSlider({
  label,
  value,
  maximum,
  milestones,
  onChange,
  hintEnd,
}: {
  label: string
  value: number
  maximum: number
  /** Amounts at which another installment disappears: one tick per crossing. */
  milestones?: readonly number[]
  onChange: (value: number) => void
  hintEnd?: string
}) {
  const { colors, radii, spacing, typography, fonts, fontScale } = useTheme()
  const track = useRef<ViewRef | null>(null)
  const percent = maximum > 0 ? Math.max(0, Math.min(100, (100 * value) / maximum)) : 0
  const latest = useRef({ maximum, value, onChange, milestones })
  latest.current = { maximum, value, onChange, milestones }

  const pan = useMemo(() => {
    const gesture = new PanGestureRecognizer()
    gesture.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.translation(view)
      return Math.abs(x) > Math.abs(y)
    }
    gesture.onPan = (recognizer, view) => {
      if (
        recognizer.state !== GestureRecognizerState.Began &&
        recognizer.state !== GestureRecognizerState.Changed
      )
        return
      const current = latest.current
      const amount = sliderAmount(
        recognizer.locationInAttachedView().x,
        view.getFrame().width,
        current.maximum,
      )
      if (amount === null || amount === current.value) return
      if (current.milestones && abonoCrossesMilestone(current.milestones, current.value, amount))
        hapticSelection()
      current.onChange(amount)
    }
    return gesture
  }, [])
  useEffect(() => () => pan.dispose(), [pan])
  useEffect(() => registerSidebarExclusion(() => track.current), [])

  // Stable on purpose: it only reads the latest ref, so the tap gesture is
  // created once and never rebuilt per render.
  const restore = useCallback(() => {
    if (latest.current.value === 0) return
    hapticSelection()
    latest.current.onChange(0)
  }, [])
  const tap = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = restore
    return gesture
  }, [restore])
  useEffect(() => () => tap.dispose(), [tap])
  const canRestore = value !== 0
  useAccessibility(
    track,
    canRestore ? `Restablecer ${label} a ${formatCOP(0)}` : `${label}, ${formatCOP(value)}`,
    canRestore ? 'button' : 'text',
    true,
    false,
    restore,
  )

  return (
    <View layout={{ gap: spacing.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text {...typography.labelLg} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
          {label}
        </Text>
        <Text
          font={fonts.textTabular}
          fontSize={Math.round(20 * fontScale)}
          lineHeight={Math.round(26 * fontScale)}
          fontWeight="semibold"
          color={colors.onSurface}
        >
          {formatCOP(value)}
        </Text>
      </View>
      <View
        ref={track}
        isUserInteractionEnabled
        gestureRecognizers={[pan]}
        layout={{ height: 44, flexDirection: 'row', alignItems: 'center' }}
      >
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            left: THUMB_SIZE / 2,
            right: THUMB_SIZE / 2,
            top: 0,
            bottom: 0,
            justifyContent: 'center',
          }}
        >
          <View
            layout={{ height: 5, flexDirection: 'row' }}
            style={{ background: colors.surfaceContainerHigh, cornerRadius: radii.full }}
          >
            <View
              layout={{ flex: percent }}
              style={{ background: colors.primary, cornerRadius: radii.full }}
            />
            <View layout={{ flex: 100 - percent }} />
          </View>
        </View>
        <View isUserInteractionEnabled={false} layout={{ flex: percent, height: 5 }} />
        <View
          isUserInteractionEnabled={false}
          layout={{ width: THUMB_SIZE, height: THUMB_SIZE, borderWidth: 3 }}
          style={{
            background: colors.surface,
            borderColor: colors.primary,
            cornerRadius: radii.full,
          }}
        />
        <View isUserInteractionEnabled={false} layout={{ flex: 100 - percent, height: 5 }} />
        <View
          layout={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <View
            isUserInteractionEnabled={canRestore}
            gestureRecognizers={[tap]}
            layout={{
              width: 44,
              height: 44,
              marginHorizontal: (THUMB_SIZE - 44) / 2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              isUserInteractionEnabled={false}
              layout={{ width: spacing.xs, height: spacing.lg, borderWidth: 1 }}
              style={{
                cornerRadius: radii.full,
                background: colors.onSurface,
                borderColor: colors.surface,
              }}
            />
          </View>
          <View layout={{ flex: 1 }} />
        </View>
      </View>
      <View layout={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
          Sin abono
        </Text>
        {hintEnd ? (
          <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
            {hintEnd}
          </Text>
        ) : null}
      </View>
    </View>
  )
}
