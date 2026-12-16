import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  InlineNotice,
  isValidISODateInput,
  SegmentedControl,
  TextField,
} from '../../components/ui'
import { formatCOP } from '../../domain/format'
import type { MovementKind } from '../../domain/types'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { DetectedAmounts } from './DetectedAmounts'
import { mergeReview, type ReviewEdits, type ReviewErrors, reviewErrors } from './reviewValues'

export function useReview(
  reading: Parameters<typeof mergeReview>[0],
  anchorDateISO: string,
  onEdit?: () => void,
  defaults?: Parameters<typeof mergeReview>[3],
) {
  const [edits, setEdits] = useState<ReviewEdits>({})
  const [errors, setErrors] = useState<ReviewErrors>({})
  const titleInputRef = useRef<TextInputRef | null>(null)
  const amountInputRef = useRef<MoneyInputHandle | null>(null)
  const [showCalendar, setShowCalendar] = useState(false)
  const values = mergeReview(reading, edits, anchorDateISO, defaults)
  function edit(change: ReviewEdits) {
    setEdits((prev) => ({ ...prev, ...change }))
    setErrors((prev) => {
      const next = { ...prev }
      delete next.confirm
      if (change.amount !== undefined) delete next.amount
      if (change.date !== undefined) delete next.date
      if (change.title !== undefined) delete next.title
      return next
    })
    onEdit?.()
  }
  function validate() {
    const next = reviewErrors(values)
    setErrors(next)
    if (next.title) titleInputRef.current?.focus()
    else if (next.amount) amountInputRef.current?.focus()
    return Object.keys(next).length === 0
  }
  function reset() {
    setEdits({})
    setErrors({})
    onEdit?.()
  }
  return {
    edits,
    edit,
    values,
    errors,
    setErrors,
    validate,
    showCalendar,
    setShowCalendar,
    titleInputRef,
    amountInputRef,
    reset,
  }
}

type Review = ReturnType<typeof useReview>

export function ReviewCalendar({ review, today }: { review: Review; today: string }) {
  const { spacing } = useTheme()
  return (
    <View layout={{ gap: spacing.md }}>
      <BackToMovement
        label="Volver a la revisión"
        onPress={() => {
          hapticSelection()
          review.setShowCalendar(false)
        }}
      />
      <MovementCalendar
        value={isValidISODateInput(review.values.date) ? review.values.date : today}
        today={today}
        onMonthChange={() => {}}
        onSelect={(date) => {
          hapticSelection()
          review.edit({ date })
          review.setShowCalendar(false)
        }}
      />
    </View>
  )
}

export function ReviewFields({
  review,
  ocrText,
  amountOptions,
  dateHint,
  amountHint,
  payment = false,
}: {
  review: Review
  ocrText?: string
  amountOptions?: number[]
  dateHint?: string
  amountHint?: string
  payment?: boolean
}) {
  const { edits, values, errors, edit, titleInputRef } = review
  const { colors, fonts, typography, spacing } = useTheme()
  const amountEdited = edits.amount !== undefined
  const setAmount = (amount: number) => edit({ amount })
  return (
    <>
      <Text
        color={colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.displayLgMobile.fontSize}
        lineHeight={typography.displayLgMobile.lineHeight}
        numberOfLines={1}
      >
        {values.amount > 0 ? formatCOP(values.amount) : 'Sin monto'}
      </Text>
      {!payment ? (
        <>
          <View layout={{ gap: spacing.xs }}>
            <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
              Tipo
            </Text>
            <SegmentedControl<MovementKind>
              options={[
                { value: 'expense', label: 'Gasto' },
                { value: 'income', label: 'Ingreso' },
              ]}
              value={values.kind}
              onChange={(kind) => edit({ kind })}
              fullWidth
            />
          </View>
          <TextField
            inputRef={titleInputRef}
            label="Nombre"
            value={values.title}
            placeholder="Ej. Éxito, Uber, transferencia"
            onChangeText={(title) => edit({ title })}
            error={errors.title}
          />
        </>
      ) : null}
      <MoneyInput
        ref={review.amountInputRef}
        label="Monto"
        value={values.amount}
        onChangeValue={setAmount}
        error={errors.amount}
      />
      {!amountEdited && amountHint ? <InlineNotice message={amountHint} /> : null}
      {ocrText ? (
        <DetectedAmounts
          text={ocrText}
          current={values.amount}
          edited={amountEdited}
          onSelect={setAmount}
        />
      ) : null}
      {amountOptions?.length ? (
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {amountOptions.map((amount) => (
            <Button
              key={amount}
              variant={amountEdited && amount === values.amount ? 'primary' : 'tonal'}
              title={formatCOP(amount)}
              accessibilityLabel={`${formatCOP(amount)}${amountEdited && amount === values.amount ? ', seleccionado' : ''}`}
              onPress={() => {
                hapticSelection()
                setAmount(amount)
              }}
            />
          ))}
        </View>
      ) : null}
      {!payment ? (
        <>
          <MovementDateField
            label="Fecha"
            value={values.date}
            error={errors.date}
            hint={edits.date === undefined ? dateHint : undefined}
            actions={[]}
            open={false}
            onToggle={() => {}}
            onCalendar={() => {
              hapticSelection()
              titleInputRef.current?.blur()
              review.amountInputRef.current?.blur()
              review.setShowCalendar(true)
            }}
          />
          <TextField
            label="Categoría (opcional)"
            value={values.category}
            placeholder="Ej. Comida, Transporte"
            onChangeText={(category) => edit({ category })}
          />
        </>
      ) : null}
    </>
  )
}
