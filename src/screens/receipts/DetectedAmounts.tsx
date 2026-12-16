import { Text, View } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import { AdvancedOptions } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP } from '../../domain/format'
import { type AmountCandidate, amountCandidates } from '../../domain/receipt/candidates'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'

export interface DetectedAmountsProps {
  text: string | undefined
  current: number
  edited: boolean
  onSelect: (value: number) => void
}

interface AmountChipProps {
  candidate: AmountCandidate
  selected: boolean
  onSelect: (value: number) => void
}

/** Tappable amount chip; it replaces the manual entry instead of adding to it. */
function AmountChip({ candidate, selected, onSelect }: AmountChipProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const amountLabel = formatCOP(candidate.value)
  const label = candidate.label.trim()
  const accessibilityLabel =
    label === '' ? `Usar monto ${amountLabel}` : `Usar monto ${label} ${amountLabel}`
  const textColor = selected ? colors.onPrimaryContainer : colors.onSurface
  const detailColor = selected ? colors.onPrimaryContainer : colors.onSurfaceVariant

  const select = () => {
    hapticSelection()
    onSelect(candidate.value)
  }
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: select,
    pressedScale: 0.95,
  })
  useAccessibility(viewRef, accessibilityLabel, 'button', true, selected, select)

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        minHeight: 44,
        justifyContent: 'center',
        gap: spacing.xxs,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
      }}
      style={{
        background: selected ? colors.primaryContainer : colors.surfaceContainer,
        cornerRadius: radii.full,
      }}
    >
      <Text
        color={textColor}
        font={fonts.tabularBold}
        fontSize={typography.labelLg.fontSize}
        lineHeight={typography.labelLg.lineHeight}
        numberOfLines={1}
      >
        {amountLabel}
      </Text>
      {label !== '' ? (
        <Text
          color={detailColor}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
          numberOfLines={1}
        >
          {label}
        </Text>
      ) : null}
    </View>
  )
}

/**
 * Amounts found by the OCR, best candidate first. Collapsed by default: the
 * manual field stays the primary path and nothing is selected automatically.
 */
export function DetectedAmounts({ text, current, edited, onSelect }: DetectedAmountsProps) {
  const { spacing } = useTheme()
  const candidates = useMemo(() => amountCandidates(text), [text])

  if (
    candidates.length === 0 ||
    (!edited && candidates.length === 1 && candidates[0]?.value === current)
  )
    return null

  const summary = `${candidates.length} ${candidates.length === 1 ? 'opción' : 'opciones'}`

  return (
    <AdvancedOptions title="Montos del comprobante" summary={summary} defaultOpen={false}>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {candidates.map((candidate) => (
          <AmountChip
            key={candidate.value}
            candidate={candidate}
            selected={edited && candidate.value === current}
            onSelect={onSelect}
          />
        ))}
      </View>
    </AdvancedOptions>
  )
}
