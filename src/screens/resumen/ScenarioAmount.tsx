import {
  GestureRecognizerState,
  PanGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import { Button, Card } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import { sliderAmount, sliderMaximum, THUMB_SIZE } from './scenarioSlider'

interface ScenarioAmountProps {
  label: string
  value: number
  onChange: (value: number) => void
  suggestedMax: number
}

export function ScenarioAmount({ label, value, onChange, suggestedMax }: ScenarioAmountProps) {
  const { colors, radii, typography, spacing, fonts, fontScale } = useTheme()
  const input = useRef<MoneyInputHandle | null>(null)
  const track = useRef<ViewRef | null>(null)
  const [editing, setEditing] = useState(false)
  const [drag, setDrag] = useState<{ amount: number; maximum: number } | null>(null)
  const maximum = drag?.amount === value ? drag.maximum : sliderMaximum(value, suggestedMax)
  const percent = Math.max(0, Math.min(100, (100 * value) / maximum))
  const latest = useRef({ maximum, value, onChange })
  latest.current = { maximum, value, onChange }

  const pan = useMemo(() => {
    const gesture = new PanGestureRecognizer()
    let range = 0
    gesture.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.translation(view)
      return Math.abs(x) > Math.abs(y)
    }
    gesture.onPan = (recognizer, view) => {
      const state = recognizer.state
      if (state === GestureRecognizerState.Began) {
        input.current?.blur()
        setEditing(false)
        range = latest.current.maximum
      } else if (state !== GestureRecognizerState.Changed) return
      const amount = sliderAmount(
        recognizer.locationInAttachedView().x,
        view.getFrame().width,
        range,
      )
      if (amount === null || amount === latest.current.value) return
      // Keep the same scale after release, even if the user dragged below the suggested max.
      setDrag({ amount, maximum: range })
      latest.current.onChange(amount)
    }
    return gesture
  }, [])
  useEffect(() => () => pan.dispose(), [pan])
  const edit = () => {
    if (editing) input.current?.focus()
    else setEditing(true)
  }
  const editLabel = `Editar ${label}, ${formatCOP(value)}`
  useAccessibility(track, editLabel, 'button', true, false, edit)

  return (
    <Card
      variant="low"
      padding={spacing.lg}
      layout={{ borderWidth: 0, paddingTop: spacing.xs, paddingBottom: spacing.xxs }}
      style={{ cornerRadius: 16 }}
    >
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
          accessibilityLabel={editing ? 'Listo' : editLabel}
          onPress={() => {
            if (!editing) return edit()
            input.current?.blur()
            setEditing(false)
          }}
          layout={{
            minWidth: 44,
            paddingHorizontal: 0,
            paddingVertical: 0,
            gap: spacing.sm,
            flexShrink: 1,
          }}
          leftIcon={
            editing ? undefined : (
              <Text
                font={fonts.textTabular}
                fontSize={Math.round(20 * fontScale)}
                lineHeight={Math.round(26 * fontScale)}
                fontWeight="semibold"
                color={colors.onSurface}
                layout={{ flexShrink: 1 }}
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
      <View
        ref={track}
        isUserInteractionEnabled
        gestureRecognizers={[pan]}
        layout={{ height: 44, flexDirection: 'row', alignItems: 'center' }}
      >
        <View
          isUserInteractionEnabled={false}
          layout={{ flex: percent, height: 5 }}
          style={{ background: colors.primary, cornerRadius: radii.full }}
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
          style={{ background: colors.surfaceContainerHigh, cornerRadius: radii.full }}
        />
      </View>
    </Card>
  )
}
