import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { formatCOP } from '../../domain/format'
import { isOpenInboxItem } from '../../domain/inbox/inboxItem'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { availableCollectionLinks } from '../../state/availableCollectionLinks'
import { useFinancialState } from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { forTransferMatching } from '../../state/transferAssociations'
import { useTheme } from '../../theme/tokens'
import { BandejaItemCard } from './BandejaItemCard'

export interface BandejaSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'BandejaSheet'>
}

export function BandejaSheet({ navigation }: BandejaSheetProps) {
  const { items, settings, pendingCount, unseenCount, markInboxSeen, confirm, ignore, undo } =
    useInbox()

  // biome-ignore lint/correctness/useExhaustiveDependencies: unseenCount is the deliberate trigger so arrivals while this sheet is open also mark seen; markInboxSeen itself is a no-op without new items.
  useEffect(() => {
    markInboxSeen()
  }, [markInboxSeen, unseenCount])

  const state = useFinancialState()
  const { colors, spacing, typography } = useTheme()

  const openItems = items.filter(isOpenInboxItem)
  const ignoredLinks = items.flatMap((item) => {
    if (item.status !== 'ignored' || item.result.status !== 'accepted' || item.duplicateOf)
      return []
    const obs = item.result.observation
    if (obs?.direction !== 'income' || obs.currency !== 'COP' || !item.result.draft) return []
    return availableCollectionLinks(
      state,
      obs.amount,
      obs.occurredAtISO,
      forTransferMatching(state, obs),
    ).map((link) => ({
      item,
      link,
      obs,
    }))
  })
  const registeredItems = items.filter((item) => item.status === 'registered').slice(0, 5)
  const { supportsTwoPanes, usableHeight } = useAdaptiveLayout()
  const [selection, select] = useState<string>()
  const [cashChoices, setCashChoices] = useState<Record<string, boolean>>({})
  const visible = [...openItems, ...registeredItems]
  const split = supportsTwoPanes && visible.length > 0
  const selected = visible.find((item) => item.id === selection)
  useEffect(() => {
    if (!selected && selection) select(undefined)
  }, [selected, selection])
  const reviewCard = (item: (typeof visible)[number], editable: boolean) => (
    <BandejaItemCard
      key={item.id}
      item={item}
      cashChoice={cashChoices[item.id]}
      setCashChoice={(choice) => setCashChoices((previous) => ({ ...previous, [item.id]: choice }))}
      anchorDateISO={state.anchorDateISO}
      debts={state.debts}
      pockets={state.pockets}
      receivables={state.receivables}
      onConfirm={(itemId, options) => confirm(itemId, options)}
      onEdit={
        editable
          ? () => navigation.navigate('AnalizarMensajeSheet', { inboxItemId: item.id })
          : undefined
      }
      onIgnore={ignore}
      onUndo={undo}
    />
  )

  const subtitle =
    pendingCount > 0
      ? `${pendingCount} ${pendingCount === 1 ? 'mensaje' : 'mensajes'} por revisar`
      : 'Movimientos detectados en tus mensajes bancarios.'

  return (
    <SheetFormLayout
      wide={split}
      title="Bandeja"
      subtitle={subtitle}
      onClose={() => navigation.goBack()}
    >
      {ignoredLinks.length === 0 && openItems.length === 0 && registeredItems.length === 0 ? (
        <EmptyStateCard
          title="Bandeja vacía"
          description={
            settings.captureEnabled || settings.smsCaptureEnabled
              ? 'Aquí aparecerán los avisos de tu banco.'
              : 'Activa las notificaciones bancarias o los SMS en Perfil → Captura.'
          }
          icon={
            <Icon
              name="movements"
              layout={{ width: 22, height: 22 }}
              style={{ tintColor: colors.primary }}
            />
          }
        />
      ) : null}

      {split ? (
        <View
          layout={{
            flexDirection: 'row',
            gap: spacing.lg,
            height: Math.floor(usableHeight * 0.65),
          }}
        >
          <ScrollView
            layout={{ flex: 2 }}
            isNestedScrollingEnabled
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent layout={{ gap: spacing.xs }}>
              {visible.map((item) => {
                const result = item.result
                const observation =
                  result.status === 'accepted' || result.status === 'review'
                    ? result.observation
                    : undefined
                const title =
                  (result.status === 'accepted' || result.status === 'review'
                    ? result.draft?.title
                    : undefined) ??
                  observation?.merchant ??
                  'Mensaje bancario'
                const amount =
                  observation?.currency === 'COP' ? formatCOP(observation.amount) : undefined
                const isSelected = item.id === selection
                const label = amount ? `${title} · ${amount}` : title
                return (
                  <View key={item.id}>
                    {item === registeredItems[0] ? (
                      <Text
                        {...typography.titleMd}
                        color={colors.onSurface}
                        layout={{ marginVertical: spacing.md }}
                      >
                        Registrados recientemente
                      </Text>
                    ) : null}
                    <Button
                      fullWidth
                      title={label}
                      accessibilityLabel={isSelected ? `${label}, seleccionado` : label}
                      variant={isSelected ? 'tonal' : 'ghost'}
                      onPress={() => select(item.id)}
                    />
                  </View>
                )
              })}
            </ScrollViewContent>
          </ScrollView>
          <ScrollView
            key={selected?.id ?? 'empty'}
            layout={{ flex: 3 }}
            isNestedScrollingEnabled
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent>
              {selected ? (
                reviewCard(selected, isOpenInboxItem(selected))
              ) : (
                <Text
                  {...typography.bodyMd}
                  color={colors.onSurfaceVariant}
                  layout={{ marginVertical: spacing.md }}
                >
                  Elige un mensaje para revisar el movimiento.
                </Text>
              )}
            </ScrollViewContent>
          </ScrollView>
        </View>
      ) : null}
      {!split && openItems.length > 0 ? (
        <View layout={{ gap: spacing.md }}>{openItems.map((item) => reviewCard(item, true))}</View>
      ) : null}

      {!split && registeredItems.length > 0 ? (
        <View layout={{ gap: spacing.md }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            fontWeight={typography.headlineMd.fontWeight}
            numberOfLines={1}
          >
            Registrados recientemente
          </Text>
          {registeredItems.map((item) => reviewCard(item, false))}
        </View>
      ) : null}
      {ignoredLinks.length ? (
        <View layout={{ gap: spacing.sm }}>
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            Mensajes ignorados con cobros ya registrados
          </Text>
          {ignoredLinks.map(({ item, link, obs }) => (
            <View key={item.id + link.entryIds.join(',')}>
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {item.rawPreview}
              </Text>
              <Button
                title={`Vincular a ${link.debtor} · ${formatCOP(obs.amount)}`}
                variant="secondary"
                onPress={() =>
                  confirm(item.id, {
                    displayedResult: item.result,
                    linkedCollectionIds: link.entryIds,
                  })
                }
              />
              {item.error ? (
                <Text {...typography.bodySm} color={colors.error}>
                  {item.error}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </SheetFormLayout>
  )
}
