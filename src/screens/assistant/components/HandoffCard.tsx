import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../../assets/icons'
import { Button, Card } from '../../../components/ui'
import { resolveHandoff } from '../../../domain/assistantViews'
import type { ChatHandoff } from '../../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import { OPERATING_POCKET_ID } from '../../../domain/pockets'
import type { Pocket, PocketId } from '../../../domain/types'
import { hapticSelection } from '../../../native/haptics'
import { useTheme } from '../../../theme/tokens'

type Destination = Pick<Pocket, 'id' | 'name' | 'balance'>

export interface HandoffCardProps {
  handoff: ChatHandoff
  onOpen: () => void
  onConfirm?: () => void
  confirmLabel?: string
  pockets?: readonly Destination[]
  destinationPocketId?: PocketId
  onSelectDestination?: (pocketId: PocketId) => void
}

function TransferDestinations({
  pockets,
  selectedId,
  onSelect,
}: {
  pockets: readonly Destination[]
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
  const resolved = resolveHandoff(handoff)
  const transfer = resolved.id === 'handoff.transfer_pockets' ? resolved.handoff : undefined
  const debt = resolved.id === 'handoff.create_debt' ? resolved.handoff.prefill : undefined
  const receivable =
    resolved.id === 'handoff.create_receivable' ? resolved.handoff.prefill : undefined
  const amount = debt?.balance ?? receivable?.amount ?? transfer?.prefill.amount
  const from = transfer?.prefill.from ?? OPERATING_POCKET_ID
  const fromLabel =
    pockets.find((pocket) => pocket.id === from)?.name ??
    (from === OPERATING_POCKET_ID ? 'Operativa' : 'Origen no disponible')
  const destinations = pockets.filter((pocket) => pocket.id !== from)
  const to = destinations.find(
    (pocket) => pocket.id === (destinationPocketId ?? transfer?.prefill.to),
  )
  const canConfirm = transfer && to && amount !== undefined && amount > 0 && onConfirm
  const direction = `${fromLabel} → ${to?.name ?? 'Elige un destino'}`
  const detail = debt
    ? [
        debt.name,
        debt.monthlyPayment !== undefined ? `${formatCOP(debt.monthlyPayment)} al mes` : undefined,
      ]
    : [
        receivable?.title,
        receivable?.expectedDateISO
          ? formatSpanishDate(receivable.expectedDateISO, 'medium')
          : undefined,
      ]
  const caption = detail.filter(Boolean).join(' · ')

  return (
    <Card variant="low" padding={spacing.sm} layout={{ gap: spacing.sm }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon
          name={transfer ? 'transfer' : debt ? 'loan' : 'receivable'}
          layout={{ width: 18, height: 18 }}
          resizeMode="contain"
          style={{ tintColor: colors.primary }}
        />
        <Text {...typography.labelMd} color={colors.primary}>
          {transfer ? 'TRANSFERENCIA' : debt ? 'DEUDA' : 'POR COBRAR'}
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
      {transfer ? (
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
      {receivable?.debtor ? (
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
            {receivable.debtor}
          </Text>
        </View>
      ) : null}
      {caption ? (
        <Text {...typography.titleMd} color={colors.onSurface}>
          {caption}
        </Text>
      ) : null}
      {canConfirm ? (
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
        accessibilityLabel={`Abrir formulario: ${transfer && amount !== undefined ? `Transferencia ${formatCOP(amount)} · ${direction}` : handoff.label}`}
        onPress={onOpen}
      />
    </Card>
  )
}
