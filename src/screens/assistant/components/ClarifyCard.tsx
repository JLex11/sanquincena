import { Text, View } from 'nitro-ui-renderer'
import { Button, Card } from '../../../components/ui'
import type { ChatSlot } from '../../../domain/chat/types'
import { useTheme } from '../../../theme/tokens'
import {
  clarifyChipOptions,
  missingSlotCopy,
  type ClarifyChipOption,
} from '../chatSessionCopy'

export interface ClarifyCardProps {
  missing: readonly ChatSlot[]
  onOpenForm: () => void
  /** Applies a slot chip: appends its text or focuses the composer to type it. */
  onPickOption?: (slot: ChatSlot, option: ClarifyChipOption) => void
}

export function ClarifyCard({ missing, onOpenForm, onPickOption }: ClarifyCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const slot = missing[0]
  const copy = slot
    ? missingSlotCopy(slot)
    : { title: 'Falta un dato', body: 'Complétalo y lo registro.' }

  return (
    <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View
          layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
        >
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
          >
            ?
          </Text>
        </View>

        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {copy.title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={2}
          >
            {copy.body}
          </Text>
        </View>

        <Button
          variant="tonal"
          size="sm"
          title="Abrir formulario"
          accessibilityLabel="Abrir formulario para completar el dato"
          onPress={onOpenForm}
          layout={{ flexShrink: 0 }}
        />
      </View>

      {onPickOption ? (
        <View layout={{ gap: spacing.sm }}>
          {missing.map((missingSlot) => (
            <View key={missingSlot} layout={{ gap: spacing.xs }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
                numberOfLines={1}
              >
                {missingSlotCopy(missingSlot).title}
              </Text>
              <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {clarifyChipOptions(missingSlot).map((option) => (
                  <Button
                    key={option.label}
                    variant="subtle"
                    size="sm"
                    title={option.label}
                    accessibilityLabel={`Completar ${missingSlotCopy(missingSlot).title}: ${option.label}`}
                    onPress={() => onPickOption(missingSlot, option)}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  )
}
