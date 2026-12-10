import { Text, View } from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AnimatedHeight, Button, EnteringView } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { DailyProjectionPoint, TimelineEvent } from '../../domain/types'
import { useTheme } from '../../theme/tokens'
import { buildDayMovements } from './dayMovements'
import type { ScrubIndexStore } from './scrubIndexStore'

const MAX_VISIBLE_ROWS = 6
const HAIRLINE = 1
// Mirrors the sm Button minHeight in components/ui/Button.tsx.
const SHOW_MORE_BUTTON_HEIGHT = 44

export interface DayMovementsPanelProps {
  store: ScrubIndexStore
  points: readonly DailyProjectionPoint[]
  eventsByDate: ReadonlyMap<string, readonly TimelineEvent[]>
  startingTotal: number
  /** Keeps the panel mounted for one collapse animation after the scrub clears. */
  visible: boolean
}

/**
 * Explains the selected projection day. The chart publishes the scrub index
 * through a tiny external store, so dragging only re-renders this panel and
 * never the whole dashboard.
 */
export const DayMovementsPanel = memo(function DayMovementsPanel({
  store,
  points,
  eventsByDate,
  startingTotal,
  visible,
}: DayMovementsPanelProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const storeIndex = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [mounted, setMounted] = useState(visible)
  const [closing, setClosing] = useState(false)
  const [expandedDate, setExpandedDate] = useState<string | null>(null)
  const lastIndexRef = useRef<number | null>(null)

  useEffect(() => {
    if (visible) {
      setMounted(true)
      setClosing(false)
      return
    }
    if (mounted) setClosing(true)
  }, [mounted, visible])

  const handleHeightSettled = useCallback(() => {
    if (!closing || visible) return
    setMounted(false)
    setClosing(false)
  }, [closing, visible])

  if (visible && storeIndex !== null) lastIndexRef.current = storeIndex
  const index = visible ? (storeIndex ?? lastIndexRef.current) : lastIndexRef.current
  if (!mounted || index === null) return null
  const point = points[index]
  if (!point) return null

  const model = buildDayMovements({
    points,
    index,
    events: eventsByDate.get(point.dateISO),
    startingTotal,
  })
  if (model === null) return null

  const expanded = expandedDate === model.dateISO
  const visibleRows = expanded ? model.rows : model.rows.slice(0, MAX_VISIBLE_ROWS)
  const hiddenCount = model.rows.length - visibleRows.length
  const showMore = hiddenCount > 0
  const showOmitted = model.omittedCount > 0
  const netColor =
    model.net > 0 ? colors.primary : model.net < 0 ? colors.error : colors.onSurfaceVariant
  const countLabel = `${model.rows.length} ${model.rows.length === 1 ? 'movimiento' : 'movimientos'}`
  const dateLabel = formatSpanishDate(model.dateISO, 'short')

  // The panel height is derived from the same tokens it renders with. Notes are
  // capped at two lines and the show-more button uses the sm control height, so
  // the target is deterministic even while the container is collapsed.
  const bodyLine = typography.bodySm.lineHeight
  const headerHeight = typography.titleMd.lineHeight + spacing.xxs + bodyLine
  const rowHeight = headerHeight + spacing.sm * 2
  const rowsHeight =
    visibleRows.length * rowHeight +
    Math.max(0, visibleRows.length - 1) * HAIRLINE +
    (showMore ? SHOW_MORE_BUTTON_HEIGHT : 0)
  const noteHeight = bodyLine * 2
  const bodyHeight = model.rows.length === 0 ? noteHeight : rowsHeight
  const noteCount = showOmitted ? 1 : 0
  const childCount = 3 + noteCount
  const contentHeight = Math.ceil(
    spacing.md +
      HAIRLINE +
      (childCount - 1) * spacing.sm +
      headerHeight +
      bodyHeight +
      noteCount * noteHeight,
  )
  const targetHeight = closing ? 0 : contentHeight

  return (
    <AnimatedHeight targetHeight={targetHeight} closing={closing} onSettled={handleHeightSettled}>
      <EnteringView>
        <View layout={{ gap: spacing.sm, paddingTop: spacing.md }}>
          <View layout={{ height: HAIRLINE }} style={{ background: colors.outlineVariant }} />

          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
                numberOfLines={1}
              >
                Movimientos del día
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                numberOfLines={1}
              >
                {model.rows.length > 0 ? `${dateLabel} · ${countLabel}` : dateLabel}
              </Text>
            </View>

            <View layout={{ alignItems: 'flex-end', gap: spacing.xxs }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
                numberOfLines={1}
              >
                Cambio del día
              </Text>
              <Text
                color={netColor}
                font={fonts.tabularBold}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                numberOfLines={1}
              >
                {formatCOP(model.net, { signed: true })}
              </Text>
            </View>
          </View>

          {model.rows.length === 0 ? (
            <Text
              layout={{ height: noteHeight }}
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={2}
            >
              {showOmitted
                ? 'Sin cambios en el saldo este día.'
                : 'Sin movimientos proyectados este día.'}
            </Text>
          ) : (
            <View>
              {visibleRows.map((row, rowIndex) => (
                <View key={row.key}>
                  {rowIndex > 0 ? (
                    <View
                      layout={{ height: HAIRLINE }}
                      style={{ background: colors.outlineVariant }}
                    />
                  ) : null}
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.md,
                      paddingVertical: spacing.sm,
                    }}
                  >
                    <View layout={{ flex: 1, gap: spacing.xxs }}>
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                        numberOfLines={1}
                      >
                        {row.title}
                      </Text>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                        numberOfLines={1}
                      >
                        {row.subtitle}
                      </Text>
                    </View>
                    <Text
                      color={row.amount > 0 ? colors.primary : colors.onSurface}
                      font={fonts.tabularBold}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      numberOfLines={1}
                    >
                      {formatCOP(row.amount, { signed: true })}
                    </Text>
                  </View>
                </View>
              ))}

              {showMore ? (
                <Button
                  title={`Ver los ${model.rows.length} movimientos`}
                  variant="ghost"
                  size="sm"
                  layout={{ alignSelf: 'flex-start' }}
                  onPress={() => setExpandedDate(model.dateISO)}
                />
              ) : null}
            </View>
          )}

          {showOmitted ? (
            <Text
              layout={{ height: noteHeight }}
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={2}
            >
              No se incluyen movimientos pagados u omitidos, tarjeta ni transferencias.
            </Text>
          ) : null}
        </View>
      </EnteringView>
    </AnimatedHeight>
  )
})
