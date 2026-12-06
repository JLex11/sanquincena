import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../../assets/icons'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../../theme/tokens'

export interface IntroCardProps {
  onPick: (prompt: string) => void
}

const PROMPTS = [
  'Gasté 45.000 en almuerzo',
  'Me llegó el salario',
  'Pagué el arriendo',
  'Cada mes pago internet',
] as const

interface IntroRowProps {
  prompt: string
  onPick: (prompt: string) => void
}

function IntroRow({ prompt, onPick }: IntroRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onPick(prompt),
    pressedScale: 0.985,
  })
  useAccessibility(viewRef, `Usar ejemplo: ${prompt}`, 'button', true, false, () => onPick(prompt))

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        padding: spacing.md,
        ...hairlineBorderLayout(1),
      }}
      style={{
        background: colors.surface,
        cornerRadius: radii.lg,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
      }}
    >
      <Text
        color={colors.onSurface}
        fontSize={typography.bodyMd.fontSize}
        lineHeight={typography.bodyMd.lineHeight}
        fontWeight={typography.bodyMd.fontWeight}
        numberOfLines={2}
        layout={{ flex: 1 }}
      >
        {prompt}
      </Text>
      <Image
        image={icons.arrow}
        resizeMode="contain"
        layout={{ width: 18, height: 18 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    </View>
  )
}

export function IntroCard({ onPick }: IntroCardProps) {
  const { colors, radii, spacing, typography } = useTheme()

  return (
    <View layout={{ gap: spacing.lg, paddingTop: spacing.xl }}>
      <View layout={{ gap: spacing.sm }}>
        <View
          layout={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
        >
          <Image
            image={icons.sparkle}
            resizeMode="contain"
            layout={{ width: 26, height: 26 }}
            style={{ tintColor: colors.primary }}
          />
        </View>
        <Text
          color={colors.onSurface}
          fontSize={typography.headlineMd.fontSize}
          lineHeight={typography.headlineMd.lineHeight}
          fontWeight={typography.headlineMd.fontWeight}
          numberOfLines={2}
        >
          ¿Qué registramos hoy?
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight={typography.bodyMd.fontWeight}
          numberOfLines={2}
        >
          Escribe como hablas; yo lleno los datos.
        </Text>
      </View>

      <View layout={{ gap: spacing.sm }}>
        {PROMPTS.map((prompt) => (
          <IntroRow key={prompt} prompt={prompt} onPick={onPick} />
        ))}
      </View>
    </View>
  )
}
