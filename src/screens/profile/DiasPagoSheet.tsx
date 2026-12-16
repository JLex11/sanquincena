import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import {
  Button,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { describePaymentDays, paymentDaysFromInput } from '../../domain/frequency'
import { hapticNotification } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions, useFinancialPreferences } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { daysForPaydayChoice, type PaydayChoice, paydayChoiceForDays } from './perfilTabs'

const PAYDAY_OPTIONS: ReadonlyArray<SegmentedOption<PaydayChoice>> = [
  { value: '15/30', label: '15 y 30' },
  { value: '30', label: 'Día 30' },
  { value: '15', label: 'Día 15' },
  { value: 'custom', label: 'Otros' },
]

export function DiasPagoSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'DiasPagoSheet'>>()
  const preferences = useFinancialPreferences()
  const { setPayCycleDays } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()

  const savedPaydays = preferences.payCycleDays ?? []
  const [choice, setChoice] = useState(() => paydayChoiceForDays(savedPaydays))
  const [customDayOne, setCustomDayOne] = useState(String(savedPaydays[0] ?? 15))
  const [customDayTwo, setCustomDayTwo] = useState(
    savedPaydays[1] !== undefined ? String(savedPaydays[1]) : '',
  )
  const days =
    choice === 'custom'
      ? paymentDaysFromInput(customDayOne, customDayTwo)
      : [...daysForPaydayChoice(choice)]
  const valid =
    choice !== 'custom' || (customDayOne !== '' && days.length === (customDayTwo ? 2 : 1))

  return (
    <SheetFormLayout
      title="Días de pago"
      subtitle="Usamos estos días para calcular cuánto puedes gastar."
      onClose={() => navigation.goBack()}
      footer={
        <Button
          title="Guardar días"
          disabled={!valid}
          onPress={() => {
            setPayCycleDays(days)
            hapticNotification('success')
            navigation.goBack()
          }}
        />
      }
    >
      <View layout={{ gap: spacing.sm }}>
        <SegmentedControl<PaydayChoice>
          options={PAYDAY_OPTIONS}
          value={choice}
          onChange={setChoice}
          fullWidth
        />
        {choice === 'custom' ? (
          <View layout={{ flexDirection: 'row', gap: spacing.md }}>
            <TextField
              label="Día 1"
              value={customDayOne}
              keyboardType="numeric"
              onChangeText={setCustomDayOne}
              onBeforeTextChange={(edit) => edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)}
              layout={{ flex: 1 }}
            />
            <TextField
              label="Día 2 (opcional)"
              value={customDayTwo}
              keyboardType="numeric"
              onChangeText={setCustomDayTwo}
              onBeforeTextChange={(edit) => edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)}
              layout={{ flex: 1 }}
            />
          </View>
        ) : null}
        {choice === 'custom' ? (
          <Text
            color={valid ? colors.onSurfaceVariant : colors.error}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
          >
            {valid
              ? describePaymentDays(days)
              : 'Elige uno o dos días distintos entre el 1 y el 31.'}
          </Text>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
