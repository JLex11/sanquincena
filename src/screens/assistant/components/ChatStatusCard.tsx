import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import type { ReactNode, RefObject } from 'react'
import { Icon } from '../../../assets/icons'
import { Card } from '../../../components/ui'
import type { ChatReceipt } from '../../../domain/chat/receipt'
import { formatCOP } from '../../../domain/format'
import { useTheme } from '../../../theme/tokens'

interface ChatStatusCardProps {
  overline: string
  /** A receipt from before snapshots were introduced has only this label. */
  label: string
  operation?: ChatReceipt['operation']
  undoneDetail?: string
  viewRef: RefObject<ViewRef | null>
  trailing?: ReactNode
  actions?: ReactNode
}

export function ChatStatusCard({
  overline,
  label,
  operation,
  undoneDetail,
  viewRef,
  trailing,
  actions,
}: ChatStatusCardProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const accent = undoneDetail ? colors.onSurfaceVariant : colors.primary

  return (
    <Card variant="surface" padding={spacing.lg} viewRef={viewRef} layout={{ gap: spacing.md }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        {!undoneDetail ? (
          <View
            layout={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}
            style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
          >
            <Icon
              name="check"
              resizeMode="contain"
              layout={{ width: 16, height: 16 }}
              style={{ tintColor: accent }}
            />
          </View>
        ) : null}
        <Text color={accent} {...typography.labelMd} layout={{ flex: 1 }}>
          {overline.toUpperCase()}
        </Text>
        {trailing}
      </View>

      {operation ? (
        <>
          <Text
            color={operation.positive ? accent : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.headlineLg.fontSize}
            lineHeight={typography.headlineLg.lineHeight}
          >
            {formatCOP(operation.amount, { signed: operation.positive === true })}
          </Text>
          <Text color={colors.onSurface} {...typography.titleLg}>
            {operation.destination
              ? `${operation.title} → ${operation.destination}`
              : operation.title}
          </Text>
          {operation.detail ? (
            <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
              {operation.detail}
            </Text>
          ) : null}
        </>
      ) : (
        <Text color={colors.onSurface} {...typography.bodyMd}>
          {label}
        </Text>
      )}

      {undoneDetail ? (
        <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
          {undoneDetail}
        </Text>
      ) : null}
      {actions ? (
        <>
          <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: spacing.sm,
            }}
          >
            {actions}
          </View>
        </>
      ) : null}
    </Card>
  )
}
