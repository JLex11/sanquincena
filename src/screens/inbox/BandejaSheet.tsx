import { Text, View } from 'nitro-ui-renderer'
import { useEffect } from 'react'
import { Icon } from '../../assets/icons'
import { EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { isOpenInboxItem } from '../../domain/inbox/inboxItem'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialState } from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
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
  const registeredItems = items.filter((item) => item.status === 'registered').slice(0, 5)

  const subtitle =
    pendingCount > 0
      ? `${pendingCount} ${pendingCount === 1 ? 'mensaje' : 'mensajes'} por revisar`
      : 'Movimientos detectados en tus mensajes bancarios.'

  return (
    <SheetFormLayout title="Bandeja" subtitle={subtitle} onClose={() => navigation.goBack()}>
      {openItems.length === 0 && registeredItems.length === 0 ? (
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

      {openItems.length > 0 ? (
        <View layout={{ gap: spacing.md }}>
          {openItems.map((item) => (
            <BandejaItemCard
              key={item.id}
              item={item}
              anchorDateISO={state.anchorDateISO}
              debts={state.debts}
              pockets={state.pockets}
              onConfirm={(itemId, options) => confirm(itemId, options)}
              onEdit={() => navigation.navigate('AnalizarMensajeSheet', { inboxItemId: item.id })}
              onIgnore={ignore}
              onUndo={undo}
            />
          ))}
        </View>
      ) : null}

      {registeredItems.length > 0 ? (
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
          {registeredItems.map((item) => (
            <BandejaItemCard
              key={item.id}
              item={item}
              anchorDateISO={state.anchorDateISO}
              debts={state.debts}
              pockets={state.pockets}
              onConfirm={(itemId, options) => confirm(itemId, options)}
              onIgnore={ignore}
              onUndo={undo}
            />
          ))}
        </View>
      ) : null}
    </SheetFormLayout>
  )
}
