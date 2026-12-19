import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../../assets/icons'
import { Button, Card } from '../../../components/ui'
import type { ChatHandoff } from '../../../domain/chat/types'
import { formatCOP } from '../../../domain/format'
import type { PocketId } from '../../../domain/types'
import { hapticSelection } from '../../../native/haptics'
import { useTheme } from '../../../theme/tokens'
import { type HandoffCardPocket, handoffCardModel } from './handoffCardModel'

export interface HandoffCardProps {
  handoff: ChatHandoff
  onOpen: () => void
  onConfirm?: () => void
  confirmLabel?: string
  pockets?: readonly HandoffCardPocket[]
  destinationPocketId?: PocketId
  onSelectDestination?: (pocketId: PocketId) => void
}

function TransferDestinations({
  pockets,
  selectedId,
  onSelect,
}: {
  pockets: readonly HandoffCardPocket[]
  selectedId?: PocketId
  onSelect: (pocketId: PocketId) => void
}) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const height = typography.titleMd.lineHeight + typography.bodySm.lineHeight + 2 * spacing.md
  return (
    <ScrollView
      showsHorizontalScrollIndicator={false}
      layout={{ flex: 0, flexDirection: 'row', height }}
    >
      <ScrollViewContent
        layout={{ flexDirection: 'row', flexShrink: 0, minWidth: '100%', gap: spacing.sm }}
      >
        {pockets.map((pocket) => {
          const selected = selectedId === pocket.id
          const balance = formatCOP(pocket.balance)
          return (
            <Card
              key={pocket.id}
              variant={selected ? 'low' : 'surface'}
              padding={spacing.sm}
              onPress={() => {
                if (!selected) hapticSelection()
                onSelect(pocket.id)
              }}
              accessibilityLabel={`Destino: ${pocket.name}. Saldo ${balance}.${selected ? ' Seleccionado.' : ''}`}
              layout={{ minWidth: 132, flexGrow: 1, justifyContent: 'center', gap: spacing.xxs }}
              style={{
                cornerRadius: radii.md,
                ...(selected
                  ? { background: colors.primaryContainer, borderColor: colors.primary }
                  : {}),
              }}
            >
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                <Text
                  {...typography.titleMd}
                  color={selected ? colors.onPrimaryContainer : colors.onSurface}
                  numberOfLines={1}
                >
                  {pocket.name}
                </Text>
                {selected ? (
                  <Icon
                    name="check"
                    resizeMode="contain"
                    layout={{ width: 16, height: 16 }}
                    style={{ tintColor: colors.primary }}
                  />
                ) : null}
              </View>
              <Text
                font={fonts.tabularBold}
                color={selected ? colors.onPrimaryContainer : colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {balance}
              </Text>
            </Card>
          )
        })}
      </ScrollViewContent>
    </ScrollView>
  )
}

export function HandoffCard({
  handoff,
  onOpen,
  onConfirm,
  confirmLabel = 'Transferir ahora',
  pockets = [],
  destinationPocketId,
  onSelectDestination,
}: HandoffCardProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const model = handoffCardModel(handoff, {
    pockets,
    destinationPocketId,
    canConfirm: onConfirm !== undefined,
  })
  if (model === undefined) return null
  const { kind, amount, destinations, to, canConfirm, direction, caption, debtor } = model

  return (
    <Card variant="low" padding={spacing.sm} layout={{ gap: spacing.sm }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon
          name={kind === 'transfer' ? 'transfer' : kind === 'debt' ? 'loan' : 'receivable'}
          layout={{ width: 18, height: 18 }}
          resizeMode="contain"
          style={{ tintColor: colors.primary }}
        />
        <Text {...typography.labelMd} color={colors.primary}>
          {kind === 'transfer' ? 'TRANSFERENCIA' : kind === 'debt' ? 'DEUDA' : 'POR COBRAR'}
        </Text>
      </View>
      {amount !== undefined ? (
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.displayLgMobile.fontSize}
          lineHeight={typography.displayLgMobile.lineHeight}
        >
          {formatCOP(amount)}
        </Text>
      ) : (
        <Text {...typography.titleMd} color={colors.onSurfaceVariant}>
          Falta el monto
        </Text>
      )}
      {kind === 'transfer' ? (
        <>
          <Text {...typography.titleLg} color={colors.onSurface}>
            {direction}
          </Text>
          {destinations.length > 0 && onSelectDestination ? (
            <TransferDestinations
              pockets={destinations}
              selectedId={to?.id}
              onSelect={onSelectDestination}
            />
          ) : null}
        </>
      ) : null}
      {debtor ? (
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            Te debe
          </Text>
          <Text
            {...typography.titleMd}
            layout={{ flex: 1 }}
            textAlign="end"
            color={colors.onSurface}
          >
            {debtor}
          </Text>
        </View>
      ) : null}
      {caption ? (
        <Text {...typography.titleMd} color={colors.onSurface}>
          {caption}
        </Text>
      ) : null}
      {canConfirm && onConfirm && amount !== undefined ? (
        <Button
          fullWidth
          size="sm"
          title={confirmLabel}
          accessibilityLabel={`${confirmLabel}: ${formatCOP(amount)} · ${direction}`}
          onPress={onConfirm}
        />
      ) : null}
      <Button
        fullWidth
        size="sm"
        variant={canConfirm ? 'ghost' : 'primary'}
        title="Abrir formulario"
        accessibilityLabel={model.openAccessibilityLabel}
        onPress={onOpen}
      />
    </Card>
  )
}
