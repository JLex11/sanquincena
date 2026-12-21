import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../../../assets/icons'
import { Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { PresentationBlock } from '../../../../domain/assistantViews'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { sharePercent } from './answerLabels'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFrame,
  answerSharePalette,
  balanceRowColor,
  ScopeBadge,
  ShareDot,
  StackedShareBar,
  useBalancePockets,
} from './answerParts'
import { PresentationBlocks } from './PresentationBlocks'

type BalanceRow = { id?: string; caption?: string; label: string; amount: number }
type MetricAnswerData = Extract<ChatAnswer, { kind: 'metric' }>

export function balanceRowKey(row: BalanceRow, index: number): string {
  return row.id ?? `${row.label}-${index}`
}

export function computeBalanceSelection(
  rows: readonly BalanceRow[],
  excludedKeys: ReadonlySet<string>,
): { includedTotal: number; excludedCount: number; shares: Array<number | undefined> } {
  let includedTotal = 0
  let excludedCount = 0
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!
    const key = balanceRowKey(row, i)
    if (excludedKeys.has(key)) {
      excludedCount += 1
    } else if (Number.isFinite(row.amount) && row.amount > 0) {
      includedTotal += row.amount
    }
  }
  const shares = rows.map((row, index) => {
    const key = balanceRowKey(row, index)
    if (excludedKeys.has(key) || includedTotal <= 0) return undefined
    return row.amount / includedTotal
  })
  return { includedTotal, excludedCount, shares }
}

const BalanceToggleRow = memo(function BalanceToggleRow({
  row,
  rowKey,
  dotColor,
  share,
  excluded,
  onToggle,
}: {
  row: BalanceRow
  rowKey: string
  dotColor: string
  share: number | undefined
  excluded: boolean
  onToggle: (key: string) => void
}) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const handlePress = useCallback(() => onToggle(rowKey), [onToggle, rowKey])
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: handlePress,
    pressedScale: 0.985,
  })
  const amountLabel = formatCOP(row.amount)
  const percent = share !== undefined ? sharePercent(share) : undefined
  useAccessibility(
    viewRef,
    `${row.label}. ${amountLabel}. ${excluded ? 'Excluido de la suma. Toca para incluir.' : `${percent ?? 0}% incluido. Toca para excluir.`}`,
    'button',
    true,
    false,
    handlePress,
  )

  return (
    <View
      ref={viewRef}
      isUserInteractionEnabled
      gestureRecognizers={gestureRecognizers}
      layout={{
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.xxs,
      }}
      style={{ opacity: excluded ? 0.5 : 1 }}
    >
      {excluded ? (
        <View
          layout={{ width: 8, height: 8, borderWidth: 1.5, flexShrink: 0 }}
          style={{ borderColor: colors.outline, cornerRadius: radii.full }}
        />
      ) : (
        <ShareDot color={dotColor} />
      )}
      <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
        <Text
          {...typography.bodyMd}
          color={excluded ? colors.onSurfaceVariant : colors.onSurface}
          numberOfLines={2}
        >
          {row.label}
        </Text>
        {row.caption ? (
          <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
            {row.caption}
          </Text>
        ) : null}
      </View>
      <Text
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        color={
          excluded ? colors.onSurfaceVariant : row.amount < 0 ? colors.error : colors.onSurface
        }
        numberOfLines={1}
        layout={{ flexShrink: 0 }}
      >
        {amountLabel}
      </Text>
      <Text
        {...typography.labelSm}
        color={colors.onSurfaceVariant}
        numberOfLines={1}
        textAlign="end"
        layout={{ minWidth: 34, flexShrink: 0 }}
      >
        {excluded || percent === undefined ? '—' : `${percent}%`}
      </Text>
    </View>
  )
})

export function InteractiveBalanceAnswer({
  blocks,
  answer,
  rows,
  pulseEnabled,
}: {
  answer: MetricAnswerData
  rows: readonly BalanceRow[]
  blocks: readonly PresentationBlock[]
  pulseEnabled: boolean
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const amountRef = useRef<ViewRef | null>(null)
  const summaryRef = useRef<ViewRef | null>(null)
  const [excludedKeys, setExcludedKeys] = useState<ReadonlySet<string>>(() => new Set())
  const palette = answerSharePalette(colors)
  const pockets = useBalancePockets()

  const { includedTotal, excludedCount, shares } = useMemo(
    () => computeBalanceSelection(rows, excludedKeys),
    [rows, excludedKeys],
  )
  const totalLabel = formatCOP(includedTotal)
  const hasExclusion = excludedCount > 0

  const toggleKey = useCallback((key: string) => {
    setExcludedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const resetAll = useCallback(() => setExcludedKeys(new Set()), [])

  const segments = useMemo(
    () =>
      rows.flatMap((row, index) => {
        const share = shares[index]
        if (share === undefined || share <= 0) return []
        return [
          {
            key: balanceRowKey(row, index),
            share,
            color: balanceRowColor({ colors, pockets, row, index, palette }),
          },
        ]
      }),
    [colors, palette, pockets, rows, shares],
  )

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, { value: totalLabel, enabled: pulseEnabled })
  useAccessibility(
    summaryRef,
    `${answer.filter.pocketId ? 'Saldo del bolsillo' : 'Distribución de tu dinero'}. ${totalLabel}. ${hasExclusion ? `${excludedCount} ${excludedCount === 1 ? 'bolsillo excluido' : 'bolsillos excluidos'}.` : 'Toca un bolsillo para excluirlo.'}`,
    'text',
    true,
    false,
    () => {},
  )

  return (
    <AnswerFrame
      title={answer.filter.pocketId ? 'Saldo del bolsillo' : 'Distribución de tu dinero'}
      leading={
        <Icon
          name="wallet"
          layout={{ width: 18, height: 18, flexShrink: 0 }}
          resizeMode="contain"
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      }
      trailing={<ScopeBadge scope={answer.scope} />}
    >
      <PresentationBlocks
        blocks={blocks}
        slots={{
          'balance.selection': () => (
            <View ref={summaryRef} layout={{ gap: spacing.xs }}>
              <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
                <AnswerAmount label={totalLabel} negative={includedTotal < 0} />
              </View>
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {hasExclusion
                  ? `${excludedCount === 1 ? '1 bolsillo excluido' : `${excludedCount} bolsillos excluidos`}`
                  : 'Toca un bolsillo para ver tu liquidez sin él.'}
              </Text>
            </View>
          ),
          'balance.distribution': () =>
            segments.length > 0 ? (
              <StackedShareBar segments={segments} height={12} />
            ) : (
              <View
                layout={{ width: '100%', height: 12 }}
                style={{ background: colors.surfaceContainerHigh, cornerRadius: radii.full }}
              />
            ),
          'balance.pockets': () => (
            <>
              <View layout={{ gap: spacing.xs }}>
                {rows.map((row, index) => {
                  const key = balanceRowKey(row, index)
                  return (
                    <BalanceToggleRow
                      key={key}
                      row={row}
                      rowKey={key}
                      dotColor={balanceRowColor({ colors, pockets, row, index, palette })}
                      share={shares[index]}
                      excluded={excludedKeys.has(key)}
                      onToggle={toggleKey}
                    />
                  )
                })}
              </View>

              {hasExclusion ? (
                <View>
                  <AnswerDivider />
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                      paddingTop: spacing.sm,
                    }}
                  >
                    <Text
                      {...typography.bodySm}
                      color={colors.onSurfaceVariant}
                      numberOfLines={2}
                      layout={{ flex: 1, flexShrink: 1 }}
                    >
                      No modifica tu saldo real.
                    </Text>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Incluir todos"
                      accessibilityLabel="Incluir todos los bolsillos en la suma"
                      onPress={resetAll}
                      layout={{ flexShrink: 0 }}
                    />
                  </View>
                </View>
              ) : null}
            </>
          ),
        }}
      />
    </AnswerFrame>
  )
}
