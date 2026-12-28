import { Text, View } from 'nitro-ui-renderer'
import { type ReactNode, useState } from 'react'
import { Button, EnteringView } from '../../../../components/ui'
import type {
  CompoundModel,
  CompoundValue,
  PresentationBlock,
  ViewAnswerMap,
} from '../../../../domain/assistantViews'
import type { SingleChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFrame,
  AnswerSectionContext,
  HorizontalBar,
  MetricGridCell,
} from './answerParts'
import { InsightBlock, PresentationBlocks } from './PresentationBlocks'

export interface CompoundAnswerProps {
  answer: ViewAnswerMap['answer.compound']
  model: CompoundModel
  blocks: readonly PresentationBlock[]
  renderSection: (answer: SingleChatAnswer) => ReactNode
}

function Hero({ value }: { value: CompoundValue }) {
  const { spacing, typography, colors } = useTheme()
  return (
    <View layout={{ gap: spacing.xxs }}>
      <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
        {value.label}
      </Text>
      <AnswerAmount label={formatCOP(value.amount)} tone={value.tone} negative={value.amount < 0} />
      <InsightBlock text={value.caption} />
    </View>
  )
}

// Different queries can return rows with the same label.
function keyed<T extends { label: string }>(values: readonly T[]) {
  const counts = new Map<string, number>()
  return values.map((value) => {
    const occurrence = (counts.get(value.label) ?? 0) + 1
    counts.set(value.label, occurrence)
    return { key: `${value.label}:${occurrence}`, value }
  })
}

function Metrics({ values }: { values: CompoundValue[] }) {
  const { spacing, fontScale = 1 } = useTheme()
  const columns = values.some(
    (value) =>
      formatCOP(value.amount).length * fontScale > 11 ||
      (value.caption?.length ?? 0) * fontScale > 40,
  )
    ? 1
    : 2
  const items = keyed(values)
  return (
    <View layout={{ gap: spacing.md }}>
      {items.map(({ key }, index) =>
        index % columns === 0 ? (
          <View key={key} layout={{ flexDirection: 'row', gap: spacing.md }}>
            {items.slice(index, index + columns).map(({ value: cell, key: cellKey }) => {
              const wrapCaption = (cell.caption?.length ?? 0) * fontScale > 16
              return (
                <View key={cellKey} layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
                  <View layout={{ flexDirection: 'row' }}>
                    <MetricGridCell
                      label={cell.label}
                      caption={wrapCaption ? undefined : cell.caption}
                      value={formatCOP(cell.amount)}
                      tone={cell.tone ?? (cell.amount < 0 ? 'negative' : 'default')}
                    />
                  </View>
                  {wrapCaption ? <InsightBlock text={cell.caption} /> : null}
                </View>
              )
            })}
          </View>
        ) : null,
      )}
    </View>
  )
}

function Rows({ values, compare = false }: { values: CompoundValue[]; compare?: boolean }) {
  const { colors, fonts, typography, spacing, fontScale } = useTheme()
  const max =
    compare && values.every((value) => value.amount >= 0)
      ? Math.max(0, ...values.map((value) => value.amount))
      : 0
  return (
    <View layout={{ gap: compare ? spacing.md : spacing.sm }}>
      {keyed(values).map(({ key, value }) => {
        const amount = formatCOP(value.amount)
        const stacked = amount.length * fontScale > 15
        const tone = value.tone ?? (value.amount < 0 ? 'negative' : 'default')
        return (
          <View key={key} layout={{ gap: spacing.xs }}>
            <View
              layout={
                stacked
                  ? { gap: spacing.xxs }
                  : { flexDirection: 'row', alignItems: 'center', gap: spacing.sm }
              }
            >
              <Text
                {...typography.bodyMd}
                color={colors.onSurfaceVariant}
                layout={stacked ? {} : { flex: 1, flexShrink: 1 }}
              >
                {value.label}
              </Text>
              <Text
                {...typography.titleMd}
                font={fonts.tabularBold}
                numberOfLines={1}
                color={
                  tone === 'negative'
                    ? colors.error
                    : tone === 'positive'
                      ? colors.primary
                      : colors.onSurface
                }
              >
                {amount}
              </Text>
            </View>
            {max > 0 ? (
              <HorizontalBar
                ratio={value.amount / max}
                color={tone === 'negative' ? colors.error : colors.primary}
              />
            ) : null}
            <InsightBlock text={value.caption} />
          </View>
        )
      })}
    </View>
  )
}

function DetailPicker(props: CompoundAnswerProps) {
  const [selected, setSelected] = useState<number>()
  return <CompoundDetails {...props} selected={selected} onSelect={setSelected} />
}

export function CompoundDetails({
  answer,
  model,
  renderSection,
  selected,
  onSelect,
}: CompoundAnswerProps & {
  selected?: number
  onSelect: (index: number | undefined) => void
}) {
  const { motion, spacing } = useTheme()
  const section =
    selected !== undefined && model.details.some((detail) => detail.index === selected)
      ? answer.answers[selected]
      : undefined
  return (
    <>
      <AnswerDivider />
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {model.details.map(({ index, label }) => {
          const active = selected === index
          const verb = active ? 'Ocultar' : 'Ver'
          return (
            <Button
              key={index}
              size="sm"
              variant={active ? 'tonal' : 'subtle'}
              layout={{ minHeight: 44, maxWidth: '100%' }}
              title={`${verb} ${label}`}
              accessibilityLabel={`${verb} detalle de ${label}`}
              onPress={() => onSelect(active ? undefined : index)}
            />
          )
        })}
      </View>
      {section ? (
        <EnteringView key={selected} offsetY={4} duration={motion.stateChange}>
          <AnswerSectionContext.Provider value={true}>
            {renderSection(section)}
          </AnswerSectionContext.Provider>
        </EnteringView>
      ) : null}
    </>
  )
}

export function CompoundAnswer(props: CompoundAnswerProps) {
  const { blocks, model } = props
  const { spacing, typography, colors } = useTheme()
  return (
    <AnswerFrame title={model.title}>
      <PresentationBlocks
        blocks={blocks}
        slots={{
          'compound.hero': () => (model.hero ? <Hero value={model.hero} /> : null),
          'compound.metrics': () => <Metrics values={model.metrics} />,
          'compound.rows': () => <Rows values={model.rows} />,
          'compound.comparison': () => <Rows values={model.comparison} compare />,
          'compound.notes': () => (
            <View layout={{ gap: spacing.sm }}>
              {keyed(model.notes).map(({ key, value: { label, text } }) => (
                <View key={key} layout={{ gap: spacing.xxs }}>
                  <Text {...typography.labelMd} color={colors.onSurface}>
                    {label}
                  </Text>
                  <InsightBlock text={text} />
                </View>
              ))}
            </View>
          ),
          'compound.details': () => <DetailPicker {...props} />,
        }}
      />
    </AnswerFrame>
  )
}
