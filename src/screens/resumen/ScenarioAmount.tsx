import { AmountSlider, Card } from '../../components/ui'
import { useTheme } from '../../theme/tokens'

interface ScenarioAmountProps {
  label: string
  value: number
  onChange: (value: number) => void
  suggestedMax: number
}

export function ScenarioAmount({ label, value, onChange, suggestedMax }: ScenarioAmountProps) {
  const { spacing } = useTheme()

  return (
    <Card
      variant="low"
      padding={spacing.lg}
      layout={{ borderWidth: 0, paddingTop: spacing.xs, paddingBottom: spacing.xxs }}
      style={{ cornerRadius: 16 }}
    >
      <AmountSlider label={label} value={value} onChange={onChange} suggestedMax={suggestedMax} />
    </Card>
  )
}
