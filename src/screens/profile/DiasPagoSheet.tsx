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
  function persistDays(first: string, second: string) {
    const days = paymentDaysFromInput(first, second)
    if (first && days.length === (second ? 2 : 1)) setPayCycleDays(days)
  }
  const initialChoice = paydayChoiceForDays(savedPaydays)
  const savedPaydayChoice = paydayChoiceForDays(savedPaydays)
  const [customPaydays, setCustomPaydays] = useState(initialChoice === 'custom')
  const [customDayOne, setCustomDayOne] = useState(String(savedPaydays[0] ?? 15))
  const [customDayTwo, setCustomDayTwo] = useState(
    savedPaydays[1] !== undefined ? String(savedPaydays[1]) : '',
  )

  return (
    <SheetFormLayout
      title="Días de pago"
      subtitle="Sin salario registrado, mandan estos días."
      onClose={() => navigation.goBack()}
      footer={<Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />}
    >
      <View layout={{ gap: spacing.sm }}>
        <SegmentedControl<PaydayChoice>
          options={PAYDAY_OPTIONS}
          value={customPaydays ? 'custom' : savedPaydayChoice}
          onChange={(choice) => {
            if (choice === 'custom') {
              setCustomPaydays(true)
              return
            }
            setCustomPaydays(false)
            setPayCycleDays([...daysForPaydayChoice(choice)])
          }}
          fullWidth
        />
        {customPaydays ? (
          <View layout={{ flexDirection: 'row', gap: spacing.md }}>
            <TextField
              label="Día 1"
              value={customDayOne}
              keyboardType="numeric"
              onChangeText={(text) => {
                setCustomDayOne(text)
                persistDays(text, customDayTwo)
              }}
              onBeforeTextChange={(edit) => edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)}
              layout={{ flex: 1 }}
            />
            <TextField
              label="Día 2 (opcional)"
              value={customDayTwo}
              keyboardType="numeric"
              onChangeText={(text) => {
                setCustomDayTwo(text)
                persistDays(customDayOne, text)
              }}
              onBeforeTextChange={(edit) => edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)}
              layout={{ flex: 1 }}
            />
          </View>
        ) : null}
        {customPaydays ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
          >
            {savedPaydays.length
              ? `Te pagarán el ${savedPaydays.join(' y el ')} de cada mes.`
              : describePaymentDays(savedPaydays)}
          </Text>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
