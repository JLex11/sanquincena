import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type RefObject, useEffect, useMemo, useRef } from 'react'
import type { MoneyInputHandle } from '../../components/MoneyInput'
import { ShareBar } from '../../components/ShareBar'
import { AmountSlider } from '../../components/ui'
import { THUMB_SIZE } from '../../components/ui/amountSliderMath'
import { registerSidebarExclusion } from '../../components/ui/sidebarGestureExclusion'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import {
  needsFineTransfer,
  stepTransfer,
  transferAmountAt,
  type transferPreview,
  type transferReserve,
} from './TransferPreviewModel'

interface TransferPreviewProps {
  preview: ReturnType<typeof transferPreview>
  destinationName: string
  sourceBalance: number
  destinationBalance: number
  sourceColor: string
  destinationColor: string
  reserve: ReturnType<typeof transferReserve>
  amount: number
  input: RefObject<MoneyInputHandle | null>
  onChange: (value: number) => void
}

function BalanceDivider(props: TransferPreviewProps) {
  const { colors, radii, spacing } = useTheme()
  const { sourceBalance, destinationBalance, preview } = props
  const total = sourceBalance + destinationBalance
  const initialShare = (sourceBalance / total) * 100
  const share = (preview.sourceAfter / total) * 100
  const segments = [
    { id: 'from', balance: preview.sourceAfter, color: props.sourceColor },
    { id: 'to', balance: preview.destinationAfter, color: props.destinationColor },
  ]
  const overlay = {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
  } as const
  const track = useRef<ViewRef | null>(null)
  const fine = needsFineTransfer(sourceBalance, destinationBalance)
  const latest = useRef(props)
  latest.current = props
  const [increase, reset, decrease, undoPart] = useMemo(
    () =>
      ([1, 0, -1, -1] as const).map((direction) => {
        const tap = new TapGestureRecognizer()
        tap.onTap = () => {
          const { input, amount, sourceBalance, onChange } = latest.current
          const next = direction === 0 ? 0 : stepTransfer(amount, sourceBalance, direction)
          if (next === amount) return
          input.current?.blur()
          hapticSelection()
          onChange(next)
        }
        return tap
      }),
    [],
  )
  useEffect(
    () => () => {
      for (const tap of [increase, reset, decrease, undoPart]) tap?.dispose()
    },
    [increase, reset, decrease, undoPart],
  )
  const pan = useMemo(() => {
    const gesture = new PanGestureRecognizer()
    gesture.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.translation(view)
      return Math.abs(x) > Math.abs(y)
    }
    gesture.onPan = (recognizer, view) => {
      const { amount, input, sourceBalance, destinationBalance, onChange } = latest.current
      if (recognizer.state === GestureRecognizerState.Began) input.current?.blur()
      else if (recognizer.state !== GestureRecognizerState.Changed) return
      const next = transferAmountAt(
        recognizer.locationInAttachedView().x,
        view.getFrame().width,
        sourceBalance,
        destinationBalance,
      )
      if (next !== null && next !== amount) {
        if (next === 0) hapticSelection()
        onChange(next)
      }
    }
    return gesture
  }, [])
  useEffect(() => () => pan.dispose(), [pan])
  useEffect(() => registerSidebarExclusion(() => track.current), [])
  useAccessibility(
    track,
    `Editar transferencia de ${formatCOP(props.amount)} a ${props.destinationName}`,
    'button',
    true,
    false,
    () => props.input.current?.focus(),
    'transfer-divider',
  )
  return (
    <View
      ref={track}
      gestureRecognizers={[pan]}
      isUserInteractionEnabled
      layout={{ height: 44, justifyContent: 'center' }}
    >
      <View isUserInteractionEnabled={false} layout={{ paddingHorizontal: THUMB_SIZE / 2 }}>
        <ShareBar idPrefix="transfer-share" segments={segments} />
      </View>
      {props.reserve.reserved > 0 ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            ...overlay,
            paddingHorizontal: THUMB_SIZE / 2,
            alignItems: 'flex-end',
            paddingBottom: spacing.xs,
          }}
        >
          <View
            layout={{
              flex: ((props.reserve.reserved - props.reserve.used) / total) * 100,
              height: spacing.xs,
            }}
            style={{ background: colors.onSurfaceVariant, cornerRadius: radii.full }}
          />
          <View
            layout={{ flex: (props.reserve.used / total) * 100, height: spacing.xs }}
            style={{ background: colors.error, cornerRadius: radii.full }}
          />
          <View layout={{ flex: ((total - props.reserve.reserved) / total) * 100 }} />
        </View>
      ) : null}
      {/* Both centers travel over the same width, including at the ends of the bar. */}
      <View isUserInteractionEnabled layout={overlay}>
        <View
          isUserInteractionEnabled
          gestureRecognizers={[increase!]}
          layout={{ flex: share, height: 44 }}
        />
        <View
          isUserInteractionEnabled
          gestureRecognizers={[undoPart!]}
          layout={{ flex: initialShare - share, height: 44 }}
        />
        <View
          isUserInteractionEnabled
          gestureRecognizers={[reset!]}
          layout={{ width: THUMB_SIZE, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <View
            layout={{ width: spacing.xs, height: spacing.xl + spacing.lg, borderWidth: 1 }}
            style={{
              background: colors.onSurface,
              borderColor: colors.surfaceContainerLowest,
              cornerRadius: radii.full,
            }}
          />
        </View>
        <View
          isUserInteractionEnabled
          gestureRecognizers={[decrease!]}
          layout={{ flex: 100 - initialShare, height: 44 }}
        />
      </View>
      {!fine ? (
        <View isUserInteractionEnabled={false} layout={overlay}>
          <View layout={{ flex: share }} />
          <View
            layout={{
              width: THUMB_SIZE,
              height: spacing.xl + spacing.sm,
              borderWidth: spacing.xxs,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: spacing.xxs,
            }}
            style={{
              background: colors.surface,
              borderColor: colors.onSurface,
              cornerRadius: radii.default,
            }}
          >
            <View
              layout={{ width: spacing.xxs, height: spacing.md }}
              style={{ background: colors.onSurface }}
            />
            <View
              layout={{ width: spacing.xxs, height: spacing.md }}
              style={{ background: colors.onSurface }}
            />
          </View>
          <View layout={{ flex: 100 - share }} />
        </View>
      ) : null}
    </View>
  )
}

export function TransferPreview(props: TransferPreviewProps) {
  const { spacing } = useTheme()
  return (
    <View layout={{ paddingHorizontal: spacing.lg }}>
      <BalanceDivider {...props} />
      {needsFineTransfer(props.sourceBalance, props.destinationBalance) ? (
        <AmountSlider
          label="Monto a transferir"
          value={props.amount}
          onChange={(amount) => {
            if (amount === 0 && props.amount > 0) hapticSelection()
            props.onChange(amount)
          }}
          externalInput={props.input}
          suggestedMax={Math.floor(props.sourceBalance)}
        />
      ) : null}
    </View>
  )
}
