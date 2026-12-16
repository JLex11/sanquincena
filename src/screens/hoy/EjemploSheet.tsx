import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import { Button, SheetFormLayout } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useTheme } from '../../theme/tokens'
import { exampleWeek } from './example'
import { spendingSummary } from './spendingSummary'

export function EjemploSheet({
  navigation,
}: {
  navigation: StackNavigationProp<RootStackParamList, 'EjemploSheet'>
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  const [expense, setExpense] = useState(18_000)
  const safe = useMemo(() => exampleWeek(expense), [expense])
  const summary = spendingSummary(safe)
  const short = safe.available < 0
  const close = () => navigation.goBack()
  const rows = [
    { label: 'Saldo después del almuerzo', amount: safe.totalBalance },
    { label: 'Servicios · 10 dic', amount: -safe.committed },
    { label: 'Disponible hasta el 15 dic', amount: safe.available },
  ]
  return (
    <SheetFormLayout
      title="Una semana de ejemplo"
      subtitle="Prueba con otro valor. Al salir se descartan los cambios."
      onClose={close}
      footer={<Button title="Salir del ejemplo" onPress={close} />}
    >
      <View layout={{ gap: spacing.lg }}>
        <View
          style={{
            background: short ? colors.warningContainer : colors.primaryContainer,
            cornerRadius: spacing.lg,
          }}
          layout={{ padding: spacing.lg, gap: spacing.xs }}
        >
          <Text {...typography.labelLg} textAlign="center" color={colors.onSurface}>
            {summary.label}
          </Text>
          <Text
            {...typography.headlineLg}
            textAlign="center"
            font={fonts.tabularBold}
            color={colors.onSurface}
          >
            {formatCOP(summary.amount)}
          </Text>
        </View>
        <MoneyInput
          label="Almuerzo del 8 dic"
          value={expense}
          onChangeValue={setExpense}
          maxDigits={8}
        />
        <View layout={{ gap: spacing.md }}>
          <Text {...typography.titleMd} color={colors.onSurface}>
            Empezaste con {formatCOP(safe.totalBalance + expense)}
          </Text>
          {rows.map((row) => (
            <View
              key={row.label}
              layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
            >
              <Text {...typography.bodyMd} layout={{ flex: 1 }} color={colors.onSurfaceVariant}>
                {row.label}
              </Text>
              <Text {...typography.titleMd} color={colors.onSurface}>
                {formatCOP(row.amount)}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </SheetFormLayout>
  )
}
