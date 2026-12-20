import { GestureRecognizerState, PanGestureRecognizer, View, type ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useEffect, useMemo, useRef } from 'react'
import type { MoneyInputHandle } from '../../components/MoneyInput'
import { THUMB_SIZE } from '../../components/ui/amountSliderMath'
import { registerSidebarExclusion } from '../../components/ui/sidebarGestureExclusion'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import { PocketShareBar } from './PocketShareBar'
import { transferAmountAt, type transferPreview } from './TransferPreviewModel'

interface TransferPreviewProps {
  preview: ReturnType<typeof transferPreview>
  destinationName: string
  sourceBalance: number
  destinationBalance: number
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
    { id: 'from', balance: preview.sourceAfter, color: colors.primary },
    { id: 'to', balance: preview.destinationAfter, color: colors.warning },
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
  const latest = useRef(props)
  latest.current = props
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
      if (next !== null && next !== amount) onChange(next)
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
        <PocketShareBar segments={segments} />
      </View>
      {/* Both centers travel over the same width, including at the ends of the bar. */}
      <View isUserInteractionEnabled={false} layout={overlay}>
        <View layout={{ flex: initialShare }} />
        <View layout={{ width: THUMB_SIZE, alignItems: 'center' }}>
          <View
            layout={{ width: spacing.xs, height: spacing.xl + spacing.lg, borderWidth: 1 }}
            style={{
              background: colors.onSurface,
              borderColor: colors.surfaceContainerLowest,
              cornerRadius: radii.full,
            }}
          />
        </View>
        <View layout={{ flex: 100 - initialShare }} />
      </View>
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
    </View>
  )
}

export function TransferPreview(props: TransferPreviewProps) {
  const { spacing } = useTheme()
  return (
    <View layout={{ paddingHorizontal: spacing.lg }}>
      <BalanceDivider {...props} />
    </View>
  )
}
