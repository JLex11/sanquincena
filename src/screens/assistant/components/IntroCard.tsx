import { Text, View } from 'nitro-ui-renderer'
import { Fragment, useState } from 'react'
import { Icon, type IconName } from '../../../assets/icons'
import { EnteringView, FloatingPill, SegmentedControl } from '../../../components/ui'
import { MagdalenaHero, useMagdalenaEnabled } from '../../../components/ui/Magdalena'
import { PlanLine } from '../../../components/ui/PlanSummary'
import { ConnectedSurface } from '../../../components/ui/TabSurface'
import type { ChatHistoryEntry } from '../../../domain/chat/session'
import { useTheme } from '../../../theme/tokens'
import { historyDateLabel } from './ChatHistoryDivider'
import { type ContextChip, INTRO_PROMPTS } from './chatLayout'

export interface IntroCardProps {
  headerInset: number
  columns: 0 | 1 | 2
  onPick: (prompt: string) => void
  entries: readonly ChatHistoryEntry[]
  questions: readonly ContextChip[]
  onResume: (id: string) => boolean
  todayISO: string
}
const questionIcons: Record<string, IconName> = {
  payment: 'calendar',
  balance: 'wallet',
  receipts: 'receipt',
  inbox: 'mail',
  spend: 'piggyBank',
  expenses: 'chart',
}
const icons: IconName[] = ['receipt', 'wallet', 'house', 'wifi']
const examples = INTRO_PROMPTS.map((prompt, i) => ({
  id: prompt,
  prompt,
  label: prompt,
  icon: icons[i] ?? 'receipt',
}))
export function IntroCard({
  headerInset,
  onPick,
  entries,
  questions,
  onResume,
  todayISO,
  columns,
}: IntroCardProps) {
  const { colors, spacing, typography } = useTheme()
  const scenic = useMagdalenaEnabled() && headerInset > 0
  const [mode, setMode] = useState<'ask' | 'record'>('ask')
  const options =
    mode === 'record'
      ? examples
      : questions.map((q) => ({ ...q, icon: questionIcons[q.id] ?? 'chat' }))
  const selector = (
    <SegmentedControl<'ask' | 'record'>
      variant="tonal"
      fullWidth
      options={[
        { value: 'ask', label: 'Consultar' },
        { value: 'record', label: 'Registrar' },
      ]}
      value={mode}
      onChange={setMode}
    />
  )
  if (columns) {
    return (
      <View
        layout={{ paddingTop: headerInset, paddingHorizontal: spacing.pageMargin, gap: spacing.xs }}
      >
        {selector}
        <EnteringView key={mode} layout={{ gap: spacing.xs }}>
          {options.map((first, index) =>
            index % columns === 0 ? (
              <View key={first.id} layout={{ flexDirection: 'row', gap: spacing.lg }}>
                {options.slice(index, index + columns).map((item) => (
                  <FloatingPill
                    key={item.id}
                    surface={false}
                    accessibilityLabel={`Usar sugerencia: ${item.label}`}
                    onPress={() => onPick(item.prompt)}
                    layout={{
                      flex: 1,
                      height: undefined,
                      minHeight: 44,
                      gap: spacing.sm,
                      paddingHorizontal: spacing.sm,
                    }}
                  >
                    <Icon
                      name={item.icon}
                      layout={{ width: 20, height: 20 }}
                      style={{ tintColor: colors.primary }}
                    />
                    <Text {...typography.bodyMd} layout={{ flex: 1 }} color={colors.onSurface}>
                      {item.label}
                    </Text>
                  </FloatingPill>
                ))}
                {columns === 2 && !options[index + 1] ? <View layout={{ flex: 1 }} /> : null}
              </View>
            ) : null,
          )}
        </EnteringView>
      </View>
    )
  }
  const backdropColor = scenic ? colors.canvas : colors.primaryContainer
  return (
    <View style={{ background: backdropColor }}>
      <MagdalenaHero tab="asistente" enabled={scenic}>
        <View
          layout={{
            alignItems: 'center',
            paddingTop: headerInset + spacing.lg,
            paddingHorizontal: spacing.pageMargin,
            paddingBottom: scenic ? spacing.xs : spacing.xl,
            gap: spacing.sm,
          }}
        >
          {!scenic ? (
            <Icon
              name="sparkle"
              layout={{ width: 36, height: 36 }}
              style={{ tintColor: colors.primary }}
            />
          ) : null}
          <Text
            {...(scenic ? typography.displayLgMobile : typography.headlineLg)}
            textAlign="center"
            color={colors.onSurface}
          >
            ¿Qué hacemos hoy?
          </Text>
          <Text
            {...typography.bodyMd}
            textAlign="center"
            color={scenic ? colors.onSurface : colors.onSurfaceVariant}
          >
            {scenic
              ? 'Pregunta por tu plata o registra un gasto.'
              : 'Pregúntame por tu dinero o cuéntame qué pagaste.'}
          </Text>
        </View>
      </MagdalenaHero>
      <ConnectedSurface backdropColor={backdropColor}>
        {selector}
        <EnteringView key={mode} layout={{ marginTop: spacing.sm }}>
          {options.map((item, index) => (
            <Fragment key={item.id}>
              {index > 0 ? (
                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              ) : null}
              <PlanLine icon={item.icon} title={item.label} onPress={() => onPick(item.prompt)} />
            </Fragment>
          ))}
        </EnteringView>
        {entries.length > 0 ? (
          <>
            <Text
              {...typography.titleLg}
              color={colors.onSurface}
              layout={{ marginTop: spacing.lg, marginBottom: spacing.sm }}
            >
              Conversaciones recientes
            </Text>
            {entries.slice(0, 2).map((entry) => (
              <PlanLine
                key={entry.id}
                icon="chat"
                title={entry.title}
                subtitle={historyDateLabel(entry.updatedAtISO, todayISO)}
                onPress={() => onResume(entry.id)}
              />
            ))}
          </>
        ) : null}
      </ConnectedSurface>
    </View>
  )
}
