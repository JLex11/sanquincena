import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EnteringView } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { useDisclosureChevron } from '../../components/ui/useDisclosureChevron'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP } from '../../domain/format'
import type { ReceivableMatch } from '../../domain/inbox/receivableMatch'
import { receivableRemainingAmount } from '../../domain/receivable'
import type { Receivable } from '../../domain/types'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'

export interface ReceivableLinkPickerProps {
  pendingReceivables: readonly Receivable[]
  suggested?: ReceivableMatch
  selectedReceivableId: string | undefined
  onSelect: (receivableId: string | undefined) => void
  amount: number
}

function settlementPreview(remaining: number, amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return `Faltan ${formatCOP(remaining)}`
  }
  const rounded = Math.round(amount)
  if (rounded > remaining) {
    return `Salda ${formatCOP(remaining)} (topado al pendiente)`
  }
  if (rounded === remaining) {
    return `Salda los ${formatCOP(remaining)} pendientes`
  }
  return `Abono parcial · quedarán ${formatCOP(remaining - rounded)}`
}

function ReceivableOptionRow({
  receivable,
  amount,
  selected,
  onPress,
}: {
  receivable: Receivable
  amount: number
  selected: boolean
  onPress: () => void
}) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const remaining = receivableRemainingAmount(receivable)
  const preview = settlementPreview(remaining, amount)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.98 })
  useAccessibility(
    viewRef,
    `${receivable.debtor}, ${receivable.title}, pendiente ${formatCOP(remaining)}, ${preview}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    selected,
    onPress,
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        minHeight: 48,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        ...(selected ? hairlineBorderLayout(1) : {}),
      }}
      style={{
        background: selected ? colors.primaryContainer : colors.surfaceContainerLow,
        cornerRadius: radii.md,
        ...(selected ? hairlineBorderStyle(colors, colors.primary) : {}),
      }}
    >
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={selected ? colors.onPrimaryContainer : colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {receivable.debtor} · {receivable.title}
        </Text>
        <Text
          color={selected ? colors.onPrimaryContainer : colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {preview}
        </Text>
      </View>
      <Text
        color={selected ? colors.primary : colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        numberOfLines={1}
      >
        {formatCOP(remaining)}
      </Text>
    </View>
  )
}

export function ReceivableLinkPicker({
  pendingReceivables,
  suggested,
  selectedReceivableId,
  onSelect,
  amount,
}: ReceivableLinkPickerProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const [open, setOpen] = useState(false)
  const chevronRef = useRef<ViewRef | null>(null)
  const toggleOpen = () => setOpen((value) => !value)
  const { viewRef: toggleRef, gestureRecognizers: toggleGestures } = usePressFeedback({
    onPress: toggleOpen,
    pressedScale: 0.98,
  })
  useDisclosureChevron(chevronRef, open)

  const selected = pendingReceivables.find((entry) => entry.id === selectedReceivableId)
  const toggleLabel = selected ? 'Cambiar cuenta por cobrar' : 'Vincular a una cuenta por cobrar'

  useAccessibility(
    toggleRef,
    `${toggleLabel}. ${open ? 'Ocultar lista.' : 'Mostrar lista.'}`,
    'button',
    true,
    open,
    toggleOpen,
  )

  if (pendingReceivables.length === 0) return null

  const suggestedPending =
    suggested !== undefined && selected === undefined
      ? pendingReceivables.find((entry) => entry.id === suggested.receivable.id)
      : undefined

  return (
    <View layout={{ gap: spacing.xs }}>
      {suggestedPending !== undefined ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
            padding: spacing.md,
          }}
          style={{ background: colors.primaryContainer, cornerRadius: radii.md }}
        >
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text
              color={colors.onPrimaryContainer}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={2}
            >
              ¿Es abono de {suggestedPending.debtor}?
            </Text>
            <Text
              color={colors.onPrimaryContainer}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={2}
            >
              {suggestedPending.title} ·{' '}
              {settlementPreview(receivableRemainingAmount(suggestedPending), amount)}
            </Text>
          </View>
          <Button
            title="Vincular"
            variant="primary"
            size="sm"
            accessibilityLabel={`Vincular a ${suggestedPending.debtor}, ${suggestedPending.title}`}
            onPress={() => {
              onSelect(suggestedPending.id)
              setOpen(false)
            }}
          />
        </View>
      ) : null}

      {selected !== undefined ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
            padding: spacing.md,
            ...hairlineBorderLayout(1),
          }}
          style={{
            background: colors.primaryContainer,
            cornerRadius: radii.md,
            ...hairlineBorderStyle(colors, colors.primary),
          }}
        >
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text
              color={colors.onPrimaryContainer}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              Vinculado a {selected.debtor}
            </Text>
            <Text
              color={colors.onPrimaryContainer}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={2}
            >
              {selected.title} · {settlementPreview(receivableRemainingAmount(selected), amount)}
            </Text>
          </View>
          <Button
            title="Quitar"
            variant="ghost"
            size="sm"
            accessibilityLabel={`Desvincular de ${selected.debtor}`}
            onPress={() => onSelect(undefined)}
          />
        </View>
      ) : null}

      <View
        ref={toggleRef}
        gestureRecognizers={toggleGestures}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 44,
          paddingVertical: spacing.xs,
          gap: spacing.sm,
        }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flex: 1 }}>
          <Icon
            name="debts"
            resizeMode="contain"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: colors.primary }}
          />
          <Text
            color={colors.primary}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {toggleLabel}
          </Text>
        </View>
        <View ref={chevronRef} layout={{ width: 12, height: 12 }}>
          <Icon
            name="arrow"
            resizeMode="contain"
            layout={{ width: 12, height: 12 }}
            style={{ tintColor: colors.primary }}
          />
        </View>
      </View>

      {open ? (
        <EnteringView>
          <View layout={{ gap: spacing.xs }}>
            {pendingReceivables.map((receivable) => (
              <ReceivableOptionRow
                key={receivable.id}
                receivable={receivable}
                amount={amount}
                selected={receivable.id === selectedReceivableId}
                onPress={() => {
                  onSelect(receivable.id === selectedReceivableId ? undefined : receivable.id)
                  setOpen(false)
                }}
              />
            ))}
          </View>
        </EnteringView>
      ) : null}
    </View>
  )
}
