import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon } from '../../assets/icons'
import { formatCOP } from '../../domain/format'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import { MoneyInput, type MoneyInputHandle } from '../MoneyInput'
import { sliderAmount, sliderMaximum, THUMB_SIZE } from './amountSliderMath'
import { Button } from './Button'
import { registerSidebarExclusion } from './sidebarGestureExclusion'
import { useAccessibility } from './useAccessibility'

export interface AmountSliderProps {
  label: string
  value: number
  onChange: (value: number) => void
  /** Fires when a drag finishes or inline editing is committed (not per drag pixel). */
  onChangeEnd?: (value: number) => void
  suggestedMax: number
  /** Optional tappable reference and tactile stop on the track. */
  referenceAmount?: number
  disabled?: boolean
  /** Reuse an existing amount field and keep the drag range fixed at suggestedMax. */
  externalInput?: RefObject<MoneyInputHandle | null>
  /** Replace the two rails behind the thumb, aligned to its travel. */
  renderRail?: (maximum: number) => ReactNode
}

/**
 * Flat horizontal COP amount slider with tap-to-edit inline MoneyInput.
 * Yields to vertical scrolling unless the gesture begins horizontally.
 */
export function AmountSlider({
  label,
  value,
  onChange,
  onChangeEnd,
  suggestedMax,
  referenceAmount,
  disabled = false,
  externalInput,
  renderRail,
}: AmountSliderProps) {
  const { colors, radii, typography, spacing, fonts, fontScale } = useTheme()
  const inlineInput = useRef<MoneyInputHandle | null>(null)
  const input = externalInput ?? inlineInput
  const track = useRef<ViewRef | null>(null)
  const [editing, setEditing] = useState(false)
  const [drag, setDrag] = useState<{ amount: number; maximum: number } | null>(null)
  const maximum = externalInput
    ? sliderMaximum(0, suggestedMax)
    : drag?.amount === value
      ? drag.maximum
      : sliderMaximum(value, suggestedMax)
  const percent = Math.max(0, Math.min(100, (100 * value) / maximum))
  const reference =
    referenceAmount !== undefined && referenceAmount > 0 && referenceAmount <= maximum
      ? referenceAmount
      : undefined
  const latest = useRef({ maximum, value, onChange, onChangeEnd, disabled, reference })
  latest.current = { maximum, value, onChange, onChangeEnd, disabled, reference }

  const pan = useMemo(() => {
    const gesture = new PanGestureRecognizer()
    let range = 0
    let active = false
    let previous = 0
    gesture.gestureRecognizerShouldBegin = (recognizer, view) => {
      if (latest.current.disabled) return false
      const { x, y } = recognizer.translation(view)
      return Math.abs(x) > Math.abs(y)
    }
    gesture.onPan = (recognizer, view) => {
      if (latest.current.disabled) return
      const state = recognizer.state
      if (state === GestureRecognizerState.Began) {
        active = true
        input.current?.blur()
        setEditing(false)
        range = latest.current.maximum
        previous = latest.current.value
      } else if (
        state === GestureRecognizerState.Ended ||
        state === GestureRecognizerState.Cancelled
      ) {
        if (active) {
          active = false
          latest.current.onChangeEnd?.(latest.current.value)
        }
        return
      } else if (state !== GestureRecognizerState.Changed) {
        return
      }
      const { reference } = latest.current
      const amount = sliderAmount(
        recognizer.locationInAttachedView().x,
        view.getFrame().width,
        range,
        reference,
      )
      if (amount === null) return
      if (
        reference !== undefined &&
        ((previous < reference && amount >= reference) ||
          (previous > reference && amount <= reference))
      )
        hapticSelection()
      previous = amount
      if (amount === latest.current.value) return
      // Keep the same scale after release, even if the user dragged below the suggested max.
      if (!externalInput) setDrag({ amount, maximum: range })
      latest.current.onChange(amount)
    }
    return gesture
  }, [input, externalInput])
  useEffect(() => () => pan.dispose(), [pan])
  useEffect(() => {
    if (disabled) return
    return registerSidebarExclusion(() => track.current)
  }, [disabled])

  const edit = () => {
    if (disabled) return
    if (externalInput || editing) input.current?.focus()
    else setEditing(true)
  }
  const commitEdit = () => {
    input.current?.blur()
    setEditing(false)
    onChangeEnd?.(latest.current.value)
  }
  const editLabel = `Editar ${label}, ${formatCOP(value)}`
  const restore = useCallback(() => {
    const { reference, value, disabled, onChange, onChangeEnd } = latest.current
    if (disabled || reference === undefined || reference === value) return
    input.current?.blur()
    setEditing(false)
    setDrag(null)
    hapticSelection()
    onChange(reference)
    onChangeEnd?.(reference)
  }, [input])
  const tap = useMemo(() => {
    if (reference === undefined) return
    const gesture = new TapGestureRecognizer()
    gesture.onTap = restore
    return gesture
  }, [reference, restore])
  useEffect(() => () => tap?.dispose(), [tap])
  const canRestore = !disabled && reference !== undefined && value !== reference
  useAccessibility(
    track,
    canRestore ? `Restablecer ${label} a ${formatCOP(reference)}` : editLabel,
    disabled ? 'text' : 'button',
    !disabled,
    disabled,
    canRestore ? restore : edit,
  )

  return (
    <View style={{ opacity: disabled ? 0.55 : 1 }}>
      {externalInput ? null : (
        <View
          layout={{
            flexDirection: 'row',
            flexWrap: editing ? 'nowrap' : 'wrap',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: spacing.sm,
          }}
        >
          <Text
            {...typography.labelLg}
            color={colors.onSurfaceVariant}
            layout={{ flex: 1, minWidth: 96 }}
          >
            {label}
          </Text>
          {editing ? (
            <MoneyInput
              ref={input}
              accessibilityLabel={label}
              value={value}
              inline
              hideClear
              autoFocus
              layout={{ flex: 1.6 }}
              onChangeValue={(amount) => {
                setDrag(null)
                onChange(amount)
              }}
            />
          ) : null}
          <Button
            variant="ghost"
            disabled={disabled}
            accessibilityLabel={editing ? 'Listo' : editLabel}
            onPress={() => {
              if (!editing) return edit()
              commitEdit()
            }}
            layout={{
              minWidth: 44,
              paddingHorizontal: 0,
              paddingVertical: 0,
              gap: spacing.sm,
              flexShrink: 0,
            }}
            leftIcon={
              editing ? undefined : (
                <Text
                  font={fonts.textTabular}
                  fontSize={Math.round(20 * fontScale)}
                  lineHeight={Math.round(26 * fontScale)}
                  fontWeight="semibold"
                  color={colors.onSurface}
                  numberOfLines={1}
                  layout={{ flexShrink: 0 }}
                >
                  {formatCOP(value)}
                </Text>
              )
            }
            rightIcon={
              <Icon
                name={editing ? 'check' : 'edit'}
                resizeMode="contain"
                layout={{ width: 15, height: 15 }}
                style={{ tintColor: colors.primary }}
              />
            }
          />
        </View>
      )}
      <View
        ref={track}
        isUserInteractionEnabled={!disabled}
        gestureRecognizers={disabled ? undefined : [pan]}
        layout={{ height: 44, flexDirection: 'row', alignItems: 'center' }}
      >
        {renderRail ? (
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
            {renderRail(maximum)}
          </View>
        ) : null}
        <View
          isUserInteractionEnabled={false}
          layout={{ flex: percent, height: 5 }}
          style={renderRail ? undefined : { background: colors.primary, cornerRadius: radii.full }}
        />
        <View
          isUserInteractionEnabled={false}
          layout={{ width: THUMB_SIZE, height: THUMB_SIZE, borderWidth: 3 }}
          style={{
            background: colors.surface,
            borderColor: colors.primary,
            cornerRadius: radii.full,
          }}
        />
        <View
          isUserInteractionEnabled={false}
          layout={{ flex: 100 - percent, height: 5 }}
          style={
            renderRail
              ? undefined
              : { background: colors.surfaceContainerHigh, cornerRadius: radii.full }
          }
        />
        {tap && reference !== undefined ? (
          <View
            isUserInteractionEnabled={canRestore}
            layout={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              flexDirection: 'row',
            }}
          >
            <View layout={{ flex: (reference / maximum) * 100 }} />
            <View
              isUserInteractionEnabled={canRestore}
              gestureRecognizers={[tap]}
              layout={{
                // Match the thumb's travel while keeping a 44-point touch target.
                marginHorizontal: (THUMB_SIZE - 44) / 2,
                width: 44,
                height: 44,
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
                  opacity: value === reference ? 0 : 1,
                }}
              />
            </View>
            <View layout={{ flex: 100 - (reference / maximum) * 100 }} />
          </View>
        ) : null}
      </View>
    </View>
  )
}
