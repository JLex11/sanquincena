import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Icon, type IconName } from '../../../assets/icons'
import { SegmentedControl } from '../../../components/ui'
import { PlanLine } from '../../../components/ui/PlanSummary'
import { ConnectedSurface } from '../../../components/ui/TabSurface'
import type { ChatHistoryEntry } from '../../../domain/chat/session'
import { useTheme } from '../../../theme/tokens'
import { historyDateLabel } from './ChatHistoryDivider'
import { type ContextChip, INTRO_PROMPTS } from './chatLayout'

export interface IntroCardProps {
  onPick: (prompt: string) => void
  entries: readonly ChatHistoryEntry[]
  questions: readonly ContextChip[]
  onResume: (id: string) => boolean
  todayISO: string
  top: number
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
export function IntroCard({ onPick, entries, questions, onResume, todayISO, top }: IntroCardProps) {
  const { colors, spacing, typography } = useTheme()
  const [mode, setMode] = useState<'ask' | 'record'>('ask')
  const options =
    mode === 'record'
      ? examples
      : questions.map((q) => ({ ...q, icon: questionIcons[q.id] ?? 'chat' }))
  return (
    <View style={{ background: colors.primaryContainer }}>
      <View
        layout={{
          alignItems: 'center',
          paddingTop: top,
          paddingHorizontal: spacing.pageMargin,
          paddingBottom: spacing.xl,
          gap: spacing.sm,
        }}
      >
        <Icon
          name="sparkle"
          layout={{ width: 36, height: 36 }}
          style={{ tintColor: colors.primary }}
        />
        <Text {...typography.headlineLg} textAlign="center" color={colors.onSurface}>
          ¿Qué hacemos hoy?
        </Text>
        <Text {...typography.bodyMd} textAlign="center" color={colors.onSurfaceVariant}>
          Pregúntame por tu dinero o cuéntame qué pagaste.
        </Text>
      </View>
      <ConnectedSurface backdropColor={colors.primaryContainer}>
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
        <View layout={{ marginTop: spacing.sm }}>
          {options.map((item, index) => (
            <View key={item.id}>
              {index > 0 ? (
                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              ) : null}
              <PlanLine icon={item.icon} title={item.label} onPress={() => onPick(item.prompt)} />
            </View>
          ))}
        </View>
        {entries.length > 0 ? (
          <View layout={{ marginTop: spacing.lg }}>
            <Text
              {...typography.titleLg}
              color={colors.onSurface}
              layout={{ marginBottom: spacing.sm }}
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
          </View>
        ) : null}
      </ConnectedSurface>
    </View>
  )
}
