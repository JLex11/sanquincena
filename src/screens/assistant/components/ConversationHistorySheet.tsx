import {
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../../../assets/icons'
import { Button, EmptyStateCard, SheetHeader } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import type { ChatHistoryEntry } from '../../../domain/chat/session'
import { formatSpanishDate } from '../../../domain/format'
import { useTheme } from '../../../theme/tokens'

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

export interface ConversationHistorySheetProps {
  visible: boolean
  entries: ChatHistoryEntry[]
  onSelect: (id: string) => void
  onClearAll?: () => void
  onClose: () => void
}

interface HistoryRowProps {
  entry: ChatHistoryEntry
  onResume: (id: string) => void
}

function HistoryRow({ entry, onResume }: HistoryRowProps) {
  const { colors, spacing, typography } = useTheme()
  const rowRef = useRef<ViewRef | null>(null)
  const dateLabel = historyEntryDateLabel(entry.updatedAtISO)
  const turnsLabel = historyTurnCountLabel(entry.turnCount)
  const accessibilityLabel = historyEntryAccessibilityLabel(entry)

  useAccessibility(rowRef, accessibilityLabel, 'text', true, false, () => {})

  return (
    <View layout={{ gap: spacing.xs, paddingVertical: spacing.sm }}>
      <View
        ref={rowRef}
        layout={{
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
        }}
      >
        <View layout={{ flex: 1, gap: spacing.xxs }}>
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
        <Button
          variant="ghost"
          size="sm"
          title="Reanudar"
          accessibilityLabel={`Reanudar conversación: ${entry.title}`}
          onPress={() => onResume(entry.id)}
          layout={{ flexShrink: 0 }}
        />
      </View>
    </View>
  )
}

/**
 * Resumable conversation history. It is an in-screen overlay rather than a
 * navigation sheet, so it can be mounted from the assistant screen with a
 * simple `visible` flag while staying inside the design system shell.
 */
export function ConversationHistorySheet({
  visible,
  entries,
  onSelect,
  onClearAll,
  onClose,
}: ConversationHistorySheetProps) {
  const { colors, radii, spacing } = useTheme()
  const insets = useSafeAreaInsets()
  const [clearArmed, setClearArmed] = useState(false)
  const scrim = usePressFeedback({
    enabled: visible,
    onPress: onClose,
    pressedScale: 1,
  })

  useEffect(() => {
    if (!visible) setClearArmed(false)
  }, [visible])

  const handleResume = useCallback(
    (id: string) => {
      setClearArmed(false)
      onSelect(id)
    },
    [onSelect],
  )

  const handleClear = useCallback(() => {
    setClearArmed(true)
  }, [])

  const handleConfirmClear = useCallback(() => {
    setClearArmed(false)
    onClearAll?.()
  }, [onClearAll])

  if (!visible) return null

  const empty = entries.length === 0
  const bottomInset = Math.max(insets.bottom, spacing.lg)

  return (
    <View layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <View
        ref={scrim.viewRef}
        gestureRecognizers={scrim.gestureRecognizers}
        isUserInteractionEnabled
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        style={{ background: colors.scrim }}
      />

      <View
        layout={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          maxHeight: '88%',
        }}
        style={{
          background: colors.background,
          cornerRadius: radii['2xl'],
          maskedCorners: ['topLeft', 'topRight'],
        }}
      >
        <SheetHeader
          title="Historial"
          subtitle={empty ? 'Sin conversaciones guardadas.' : historyCountLabel(entries.length)}
          onClose={onClose}
          closeLabel="Cerrar historial"
          showGrabber
          respectSafeAreaTop={false}
        />

        {empty ? (
          <View layout={{ padding: spacing.lg, paddingBottom: bottomInset }}>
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
          </View>
        ) : (
          <>
            <ScrollView
              layout={{ flex: 0, flexShrink: 1 }}
              showsVerticalScrollIndicator={false}
              isNestedScrollingEnabled
              contentInsetAdjustmentBehavior="never"
            >
              <ScrollViewContent layout={{ flexShrink: 0 }}>
                <View
                  layout={{
                    paddingHorizontal: spacing.pageMargin,
                    paddingBottom: spacing.md,
                  }}
                >
                  {entries.map((entry, index) => (
                    <View key={entry.id} layout={{ gap: 0 }}>
                      {index > 0 ? (
                        <View
                          layout={{ height: 1 }}
                          style={{ background: colors.outlineVariant }}
                        />
                      ) : null}
                      <HistoryRow entry={entry} onResume={handleResume} />
                    </View>
                  ))}
                </View>
              </ScrollViewContent>
            </ScrollView>

            {onClearAll ? (
              <View layout={{ gap: spacing.sm }}>
                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                <View
                  layout={{
                    paddingHorizontal: spacing.lg,
                    paddingTop: spacing.sm,
                    paddingBottom: bottomInset,
                  }}
                >
                  {clearArmed ? (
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
                        title="Confirmar borrado"
                        accessibilityLabel="Confirmar borrado de todo el historial"
                        onPress={handleConfirmClear}
                        layout={{ flex: 1 }}
                      />
                    </View>
                  ) : (
                    <Button
                      variant="destructiveGhost"
                      title="Borrar historial"
                      accessibilityLabel="Borrar todo el historial de conversaciones"
                      onPress={handleClear}
                      fullWidth
                    />
                  )}
                </View>
              </View>
            ) : null}
          </>
        )}
      </View>
    </View>
  )
}
