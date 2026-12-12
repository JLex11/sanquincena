import { Text, View } from 'nitro-ui-renderer'
import { Button, Card } from '../../../components/ui'
import type { ChatSlot, MovementDraft } from '../../../domain/chat/types'
import { useTheme } from '../../../theme/tokens'
import {
  type ClarifyChipOption,
  clarifyChipOptions,
  clarifyProgress,
  missingSlotCopy,
} from '../chatSessionCopy'

export interface ClarifyCardProps {
  missing: readonly ChatSlot[]
  draft?: MovementDraft
  pocket?: string
  onOpenForm: () => void
  onPickOption?: (slot: ChatSlot, option: ClarifyChipOption) => void
}

export function ClarifyCard({
  missing,
  draft,
  pocket,
  onOpenForm,
  onPickOption,
}: ClarifyCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const slot = missing[0]
  const title = slot ? missingSlotCopy(slot).title : 'Falta un dato'
  const { summary, completed, total } = clarifyProgress(draft, missing, pocket)
  const remaining = missing.length - 1
  return (
    <Card variant="low" padding={spacing.sm} layout={{ gap: spacing.sm }}>
      {summary ? (
        <View layout={{ gap: spacing.xxs }}>
          <Text {...typography.labelMd} color={colors.primary}>
            YA ENTENDÍ
          </Text>
          <Text {...typography.titleLg} color={colors.onSurface}>
            {summary}
          </Text>
        </View>
      ) : null}
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text {...typography.titleMd} color={colors.onSurface} layout={{ flex: 1 }}>
          {title}
        </Text>
        {total > 0 ? (
          <Text
            {...typography.labelMd}
            color={colors.onSurfaceVariant}
          >{`${completed} de ${total} datos`}</Text>
        ) : null}
      </View>
      {total > 0 ? (
        <View layout={{ flexDirection: 'row', gap: spacing.xs }}>
          {Array.from({ length: total }, (_, i) => (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: a segment represents its fixed position in the progress bar
              key={i}
              layout={{ height: spacing.xs, flex: 1 }}
              style={{
                background: i < completed ? colors.primary : colors.surfaceContainerHigh,
                cornerRadius: radii.full,
              }}
            />
          ))}
        </View>
      ) : null}
      {slot && onPickOption ? (
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {clarifyChipOptions(slot).map((option) => (
            <Button
              key={option.label}
              variant="tonal"
              size="sm"
              title={option.label}
              accessibilityLabel={`Completar ${title}: ${option.label}`}
              onPress={() => onPickOption(slot, option)}
            />
          ))}
        </View>
      ) : null}
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}
      >
        {remaining > 0 ? (
          <Text
            {...typography.bodySm}
            color={colors.onSurfaceVariant}
          >{`+${remaining} ${remaining === 1 ? 'dato' : 'datos'} más`}</Text>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          title={
            summary && remaining <= 0 ? 'Abrir formulario con estos datos' : 'Abrir formulario'
          }
          onPress={onOpenForm}
        />
      </View>
    </Card>
  )
}
