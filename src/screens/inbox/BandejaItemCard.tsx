import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { InboxItem } from '../../domain/inbox/inboxItem'
import { useTheme } from '../../theme/tokens'
import { accountLabel, cashEffectCopy, registeredCashCopy, reviewCopy, typeLabel } from './bankCopy'

export interface BandejaItemCardProps {
  item: InboxItem
  anchorDateISO: string
  onConfirm: (itemId: string, affectsCash: boolean, allowDuplicate: boolean) => void
  onIgnore: (itemId: string) => void
  onUndo: (itemId: string) => void
}

function duplicateCopy(duplicate: NonNullable<InboxItem['duplicateOf']>): string {
  const origin =
    duplicate.kind === 'receipt'
      ? 'un comprobante'
      : duplicate.kind === 'inbox'
        ? 'otro mensaje de la bandeja'
        : 'otro movimiento'
  const detail = duplicate.label !== undefined ? ` (${duplicate.label})` : ''
  return `Este movimiento ya se registró desde ${origin}${detail}. Revísalo para no contarlo dos veces.`
}

export function BandejaItemCard({
  item,
  anchorDateISO,
  onConfirm,
  onIgnore,
  onUndo,
}: BandejaItemCardProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const result = item.result
  const observation =
    result.status === 'accepted' || result.status === 'review' ? result.observation : undefined
  const draft =
    result.status === 'accepted' || result.status === 'review' ? result.draft : undefined
  const reviewReason = result.status === 'review' ? result.reason : undefined
  const [affectsCash, setAffectsCash] = useState(
    () => observation === undefined || observation.occurredAtISO >= anchorDateISO,
  )
  const occurredAtISO = observation?.occurredAtISO

  // A merged message can change its date, and reconciling moves the anchor.
  // Keep the suggested cash effect in sync without discarding a manual choice
  // when nothing about the item changed.
  useEffect(() => {
    if (occurredAtISO === undefined) return
    setAffectsCash(occurredAtISO >= anchorDateISO)
  }, [anchorDateISO, occurredAtISO])

  const title =
    draft?.title ??
    observation?.merchant ??
    (observation !== undefined ? typeLabel(observation.type) : 'Mensaje bancario')

  const meta = [
    observation !== undefined ? formatSpanishDate(observation.occurredAtISO, 'medium') : undefined,
    draft?.category !== undefined && draft.category !== '' ? draft.category : undefined,
    observation !== undefined ? accountLabel(observation) : undefined,
    observation?.counterpartyAccount !== undefined
      ? `a cuenta *${observation.counterpartyAccount}`
      : undefined,
  ].filter((part): part is string => part !== undefined)

  if (item.status === 'registered') {
    return (
      <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Badge label="Registrado" tone="primary" size="sm" />
          {observation !== undefined ? (
            <Text
              color={observation.direction === 'income' ? colors.primary : colors.onSurfaceVariant}
              font={fonts.tabularRegular}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={1}
            >
              {formatCOP(observation.amount)}
            </Text>
          ) : null}
        </View>

        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={2}
        >
          {title}
        </Text>

        {meta.length > 0 ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            numberOfLines={2}
          >
            {meta.join(' · ')}
          </Text>
        ) : null}

        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {registeredCashCopy(observation?.direction, item.registration?.affectsCash)}
        </Text>

        <Button title="Deshacer" variant="secondary" fullWidth onPress={() => onUndo(item.id)} />
      </Card>
    )
  }

  const canConfirm =
    draft !== undefined && observation !== undefined && observation.type !== 'card_payment'

  return (
    <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: spacing.xs,
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {observation !== undefined ? typeLabel(observation.type) : 'Mensaje'}
          </Text>
          {reviewReason !== undefined ? <Badge label="Revisar" tone="warning" size="sm" /> : null}
        </View>

        {observation !== undefined ? (
          <Text
            color={observation.direction === 'income' ? colors.primary : colors.onSurface}
            font={fonts.tabularRegular}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            fontWeight={typography.headlineMd.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(observation.amount)}
          </Text>
        ) : null}
      </View>

      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
        numberOfLines={2}
      >
        {title}
      </Text>

      {meta.length > 0 ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={2}
        >
          {meta.join(' · ')}
        </Text>
      ) : null}

      {reviewReason !== undefined ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {reviewCopy(reviewReason)}
        </Text>
      ) : null}

      {item.error !== undefined ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {item.error}
        </Text>
      ) : null}

      {item.duplicateOf !== undefined ? (
        <View layout={{ gap: spacing.xs }}>
          <Badge label="Posible duplicado" tone="warning" size="sm" />
          <Text
            color={colors.error}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {duplicateCopy(item.duplicateOf)}
          </Text>
        </View>
      ) : null}

      {canConfirm ? (
        <View layout={{ gap: spacing.sm }}>
          <ToggleSwitch
            value={affectsCash}
            onValueChange={setAffectsCash}
            label="Afectar saldo"
            accessibilityLabel={`Afectar saldo al registrar ${title}`}
          />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {cashEffectCopy(observation?.direction, affectsCash)}
          </Text>
          <Button
            title={affectsCash ? 'Registrar y pagar' : 'Registrar solo historial'}
            variant="primary"
            fullWidth
            onPress={() => onConfirm(item.id, affectsCash, false)}
          />
          {item.duplicateOf !== undefined ? (
            <Button
              title="Registrar de todos modos"
              variant="secondary"
              fullWidth
              onPress={() => onConfirm(item.id, affectsCash, true)}
            />
          ) : null}
        </View>
      ) : null}

      <Button title="Ignorar" variant="secondary" fullWidth onPress={() => onIgnore(item.id)} />
    </Card>
  )
}
