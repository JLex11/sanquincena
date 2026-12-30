import { MessageInbox } from 'app-messageinbox'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import {
  Button,
  Card,
  EmptyStateCard,
  InlineNotice,
  SheetFormLayout,
  TransientNotice,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { formatCOP } from '../../domain/format'
import { type InboxItem, isOpenInboxItem } from '../../domain/inbox/inboxItem'
import { otherProfile } from '../../domain/profiles'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { availableCollectionLinks } from '../../state/availableCollectionLinks'
import { useFinancialState } from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import {
  setPendingPostSwitchRoute,
  useProfileActions,
  useProfileLabel,
  useProfileRegistry,
} from '../../state/ProfileStore'
import { forTransferMatching } from '../../state/transferAssociations'
import { useTheme } from '../../theme/tokens'
import { BandejaItemCard } from './BandejaItemCard'

export interface BandejaSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'BandejaSheet'>
}

const EXIT_MARGIN_MS = 30
const UNDO_VISIBLE_MS = 8000

function DepartingCard({ onDone, children }: { onDone: () => void; children: ReactNode }) {
  const { motion } = useTheme()
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => {
    const timer = setTimeout(() => onDoneRef.current(), motion.surfaceExit * 1000 + EXIT_MARGIN_MS)
    return () => clearTimeout(timer)
  }, [motion.surfaceExit])

  return (
    <View isUserInteractionEnabled={false} layout={{ width: '100%' }}>
      {children}
    </View>
  )
}

export function BandejaSheet({ navigation }: BandejaSheetProps) {
  const { items, settings, pendingCount, unseenCount, markInboxSeen, confirm, ignore, undo } =
    useInbox()
  const [captureSupported] = useState(() => {
    try {
      return new MessageInbox().isSupported()
    } catch {
      return false
    }
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: unseenCount is the deliberate trigger so arrivals while this sheet is open also mark seen; markInboxSeen itself is a no-op without new items.
  useEffect(() => {
    markInboxSeen()
  }, [markInboxSeen, unseenCount])

  const state = useFinancialState()
  const { activeProfile, hasBothProfiles } = useProfileRegistry()
  const { switchProfile } = useProfileActions()
  const activeProfileLabel = useProfileLabel(activeProfile)
  const targetProfile = otherProfile(activeProfile)
  const targetProfileLabel = useProfileLabel(targetProfile)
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
  const [undoTarget, setUndoTarget] = useState<{ id: string } | undefined>(undefined)
  const [undoVisible, setUndoVisible] = useState(false)
  const [undoError, setUndoError] = useState<string>()
  const [departing, setDeparting] = useState<{ item: InboxItem; key: string }[]>([])
  const departingCounter = useRef(0)
  const visible = [...openItems, ...registeredItems]
  const split = supportsTwoPanes && visible.length > 0
  const selected = visible.find((item) => item.id === selection)
  useEffect(() => {
    if (!selected && selection) select(undefined)
  }, [selected, selection])
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new ignored item restarts the undo window.
  useEffect(() => {
    if (!undoVisible) return
    const timer = setTimeout(() => setUndoVisible(false), UNDO_VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [undoTarget, undoVisible])
  const handleIgnore = (item: InboxItem) => {
    if (!isOpenInboxItem(item)) return
    setUndoError(undefined)
    setUndoTarget({ id: item.id })
    setUndoVisible(true)
    if (!split) {
      departingCounter.current += 1
      const key = `${item.id}-${departingCounter.current}`
      setDeparting((previous) => [...previous, { item, key }])
    }
    ignore(item.id)
  }
  const restoreIgnored = () => {
    if (undoTarget === undefined) return
    const restored = undo(undoTarget.id)
    if (restored !== true) {
      hapticNotification('error')
      setUndoError('No se pudo recuperar el mensaje. Revisa la bandeja antes de continuar.')
      setUndoVisible(false)
      return
    }
    hapticSelection()
    setUndoError(undefined)
    setDeparting((previous) => previous.filter((entry) => entry.item.id !== undoTarget.id))
    setUndoVisible(false)
  }
  const reviewCard = (item: (typeof visible)[number], editable: boolean, exiting = false) => (
    <BandejaItemCard
      key={item.id}
      item={item}
      exiting={exiting}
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
      onIgnore={() => handleIgnore(item)}
      onUndo={undo}
    />
  )

  const subtitle =
    pendingCount > 0
      ? `${pendingCount} ${pendingCount === 1 ? 'mensaje' : 'mensajes'} por revisar`
      : 'Revisa los movimientos detectados en tus mensajes.'
  const captureEnabled = settings.captureEnabled || settings.smsCaptureEnabled
  const analyzeMessage = {
    label: 'Analizar mensaje',
    onPress: () => navigation.replace('AnalizarMensajeSheet'),
  }

  return (
    <SheetFormLayout
      wide={split}
      title="Bandeja"
      subtitle={subtitle}
      onClose={() => navigation.goBack()}
    >
      {hasBothProfiles ? (
        <Card variant="container" padding={spacing.sm} layout={{ marginBottom: spacing.sm }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Icon
                name={activeProfile === 'business' ? 'briefcase' : 'user'}
                resizeMode="contain"
                layout={{ width: 16, height: 16 }}
                style={{ tintColor: colors.primary }}
              />
              <Text {...typography.bodySm} color={colors.onSurface} numberOfLines={1}>
                {`Registrando en ${activeProfileLabel}`}
              </Text>
            </View>
            <Button
              title={`A ${targetProfileLabel}`}
              accessibilityLabel={`Cambiar destino a ${targetProfileLabel}`}
              variant="secondary"
              size="sm"
              onPress={() => {
                setPendingPostSwitchRoute('BandejaSheet')
                switchProfile(targetProfile)
              }}
            />
          </View>
        </Card>
      ) : null}
      {undoTarget !== undefined ? (
        <TransientNotice
          visible={undoVisible}
          message="Mensaje ignorado"
          actionLabel="Deshacer"
          onAction={restoreIgnored}
          onClosed={() => {
            if (!undoVisible) setUndoTarget(undefined)
          }}
          layout={{ marginBottom: spacing.sm }}
        />
      ) : null}
      {undoError ? <InlineNotice message={undoError} tone="error" /> : null}
      {ignoredLinks.length === 0 &&
      openItems.length === 0 &&
      registeredItems.length === 0 &&
      departing.length === 0 ? (
        <EmptyStateCard
          title="Bandeja vacía"
          description={
            !captureSupported
              ? 'La captura automática de notificaciones y SMS no está disponible en este dispositivo. Puedes pegar un mensaje de tu banco para revisarlo.'
              : captureEnabled
                ? 'Los avisos compatibles pueden aparecer aquí si tienen los permisos necesarios.'
                : 'Configura la captura de notificaciones o SMS y sus permisos para detectar movimientos.'
          }
          primaryAction={
            captureSupported
              ? {
                  label: captureEnabled ? 'Revisar captura' : 'Configurar captura',
                  onPress: () => navigation.replace('PerfilConfig', { tab: 'captura' }),
                }
              : analyzeMessage
          }
          secondaryAction={captureSupported ? analyzeMessage : undefined}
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
      {!split && (openItems.length > 0 || departing.length > 0) ? (
        <View layout={{ gap: spacing.md }}>
          {openItems.map((item) => reviewCard(item, true))}
          {departing.map((entry) => (
            <DepartingCard
              key={entry.key}
              onDone={() =>
                setDeparting((previous) => previous.filter((row) => row.key !== entry.key))
              }
            >
              {reviewCard(entry.item, false, true)}
            </DepartingCard>
          ))}
        </View>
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
                onPress={() => {
                  const outcome = confirm(item.id, {
                    displayedResult: item.result,
                    linkedCollectionIds: link.entryIds,
                  })
                  if (outcome.ok) {
                    hapticNotification('success')
                  } else if (outcome.error?.includes('Registrar de todos modos')) {
                    hapticNotification('warning')
                  } else {
                    hapticNotification('error')
                  }
                }}
              />
              {item.error ? <InlineNotice message={item.error} tone="error" /> : null}
            </View>
          ))}
        </View>
      ) : null}
    </SheetFormLayout>
  )
}
