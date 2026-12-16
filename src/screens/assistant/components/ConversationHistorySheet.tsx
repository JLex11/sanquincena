import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useCallback, useState } from 'react'
import { Icon } from '../../../assets/icons'
import {
  Button,
  EmptyStateCard,
  EnteringView,
  FloatingIconButton,
  SheetFormLayout,
} from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import type { ChatHistoryEntry } from '../../../domain/chat/session'
import { formatSpanishDate } from '../../../domain/format'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../../navigation/types'
import { useTheme } from '../../../theme/tokens'

declare const require: (specifier: string) => {
  hapticNotification: (kind: 'warning' | 'success') => void
}

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** First 10 characters of the stored timestamp, validated as YYYY-MM-DD. */
export function historyEntryDateISO(updatedAtISO: string): string | undefined {
  if (typeof updatedAtISO !== 'string' || updatedAtISO.length < 10) return undefined
  const day = updatedAtISO.slice(0, 10)
  return ISO_DAY_RE.test(day) ? day : undefined
}

/** Spanish date for the history row; malformed timestamps degrade gracefully. */
export function historyEntryDateLabel(updatedAtISO: string): string {
  const day = historyEntryDateISO(updatedAtISO)
  if (day === undefined) return 'Fecha desconocida'
  try {
    return formatSpanishDate(day, 'medium')
  } catch {
    return 'Fecha desconocida'
  }
}

export function historyTurnCountLabel(turnCount: number): string {
  const count = Number.isFinite(turnCount) ? Math.max(0, Math.trunc(turnCount)) : 0
  return count === 1 ? '1 turno' : `${count} turnos`
}

export function historyCountLabel(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0
  return safe === 1 ? '1 conversación guardada' : `${safe} conversaciones guardadas`
}

export function historyEntryAccessibilityLabel(entry: ChatHistoryEntry): string {
  return `${entry.title}. ${historyEntryDateLabel(entry.updatedAtISO)}. ${historyTurnCountLabel(entry.turnCount)}. Reanudar.`
}

interface HistoryRowProps {
  entry: ChatHistoryEntry
  onResume: (id: string) => void
  onDelete?: (id: string) => void
}

function HistoryRow({ entry, onResume, onDelete }: HistoryRowProps) {
  const { colors, spacing, typography } = useTheme()
  const resume = () => onResume(entry.id)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: resume })
  const dateLabel = historyEntryDateLabel(entry.updatedAtISO)
  const turnsLabel = historyTurnCountLabel(entry.turnCount)
  const accessibilityLabel = historyEntryAccessibilityLabel(entry)

  useAccessibility(viewRef, accessibilityLabel, 'button', true, false, resume)

  return (
    <View layout={{ gap: spacing.xs, paddingVertical: spacing.sm }}>
      <View
        layout={{
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
        }}
      >
        <View
          ref={viewRef}
          gestureRecognizers={gestureRecognizers}
          layout={{ flex: 1, minHeight: 44, justifyContent: 'center', gap: spacing.xxs }}
        >
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={2}
          >
            {entry.title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {`${dateLabel} · ${turnsLabel}`}
          </Text>
        </View>
        {onDelete ? (
          <FloatingIconButton
            surface={false}
            icon="trash"
            tintColor={colors.onSurfaceVariant}
            accessibilityLabel={`Borrar conversación ${entry.title}`}
            onPress={() => onDelete(entry.id)}
          />
        ) : null}
      </View>
    </View>
  )
}

export function ConversationHistoryPanel({
  entries,
  onResume,
  onManage,
  width,
}: {
  entries: readonly ChatHistoryEntry[]
  onResume: (id: string) => void
  onManage: () => void
  width: number
}) {
  const { colors, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View layout={{ width }} style={{ background: colors.surfaceContainerLow }}>
      <EnteringView layout={{ flex: 1 }}>
        <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
          <ScrollViewContent
            layout={{
              paddingTop: insets.top + spacing.lg,
              paddingBottom: insets.bottom + spacing.lg,
              paddingHorizontal: spacing.pageMargin,
              gap: spacing.sm,
            }}
          >
            <Text {...typography.titleLg} color={colors.onSurface}>
              Historial
            </Text>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {entries.length
                ? historyCountLabel(entries.length)
                : 'Aquí aparecerán las conversaciones que cierres.'}
            </Text>
            {entries.map((entry) => (
              <HistoryRow key={entry.id} entry={entry} onResume={onResume} />
            ))}
            {entries.length > 0 ? (
              <Button variant="ghost" title="Gestionar historial" onPress={onManage} />
            ) : null}
          </ScrollViewContent>
        </ScrollView>
      </EnteringView>
    </View>
  )
}

/**
 * Native modal sheet with the resumable conversations. The assistant screen
 * owns the chat session, so the entries snapshot and the resume/clear
 * callbacks travel as route params (in-memory navigation) instead of a second
 * session instance. Entries are mirrored locally only so confirming the
 * clear-all empties the list in the same commit that delegates to the session.
 */
export function ConversationHistorySheet() {
  const { colors, spacing } = useTheme()
  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, 'HistorialAsistenteSheet'>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'HistorialAsistenteSheet'>>()
  const params = route.params
  const [entries, setEntries] = useState<ChatHistoryEntry[]>(params.entries)
  const [clearArmed, setClearArmed] = useState(false)
  const [selected, setSelected] = useState<ChatHistoryEntry>()

  const handleResume = useCallback(
    (id: string) => {
      setClearArmed(false)
      params.onResume(id)
      navigation.goBack()
    },
    [navigation, params],
  )

  const handleClear = useCallback(() => {
    setSelected(undefined)
    setClearArmed(true)
    require('../../../native/haptics').hapticNotification('warning')
  }, [])

  const handleConfirmClear = useCallback(() => {
    setClearArmed(false)
    if (selected) {
      params.onDelete?.(selected.id)
      setEntries((items) => items.filter((item) => item.id !== selected.id))
      setSelected(undefined)
      require('../../../native/haptics').hapticNotification('success')
      return
    }
    params.onClearAll?.()
    setEntries([])
    require('../../../native/haptics').hapticNotification('success')
  }, [params, selected])

  const empty = entries.length === 0

  return (
    <SheetFormLayout
      title="Historial"
      subtitle={empty ? undefined : historyCountLabel(entries.length)}
      onClose={() => navigation.goBack()}
      closeLabel="Cerrar historial"
      footerPlacement="fixed"
      remeasureKey={`history-${entries.length}-${clearArmed}`}
      footer={
        !empty && params.onClearAll ? (
          clearArmed ? (
            <View layout={{ gap: spacing.sm }}>
              {selected ? (
                <Text color={colors.onSurface} numberOfLines={2}>
                  ¿Borrar «{selected.title}»?
                </Text>
              ) : null}
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  variant="secondary"
                  title="Cancelar"
                  accessibilityLabel="Cancelar borrado del historial"
                  onPress={() => setClearArmed(false)}
                  layout={{ flex: 1 }}
                />
                <Button
                  variant="destructive"
                  title={selected ? 'Borrar' : 'Borrar todo'}
                  accessibilityLabel={
                    selected
                      ? `Confirmar borrado de ${selected.title}`
                      : 'Confirmar borrado de todo el historial'
                  }
                  onPress={handleConfirmClear}
                  layout={{ flex: 1.5 }}
                />
              </View>
            </View>
          ) : (
            <Button
              variant="destructiveGhost"
              title="Borrar historial"
              accessibilityLabel="Borrar todo el historial de conversaciones"
              onPress={handleClear}
              fullWidth
            />
          )
        ) : undefined
      }
    >
      {empty ? (
        <EmptyStateCard
          title="Sin conversaciones guardadas"
          description="Cuando cierres una conversación aparecerá aquí para reanudarla con todo su contexto."
          icon={
            <Icon
              name="clock"
              layout={{ width: 22, height: 22 }}
              style={{ tintColor: colors.primary }}
            />
          }
        />
      ) : (
        <View layout={{ gap: 0 }}>
          {entries.map((entry, index) => (
            <View key={entry.id} layout={{ gap: 0 }}>
              {index > 0 ? (
                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              ) : null}
              <HistoryRow
                entry={entry}
                onResume={handleResume}
                onDelete={
                  params.onDelete
                    ? () => {
                        setSelected(entry)
                        setClearArmed(true)
                        require('../../../native/haptics').hapticNotification('warning')
                      }
                    : undefined
                }
              />
            </View>
          ))}
        </View>
      )}
    </SheetFormLayout>
  )
}
