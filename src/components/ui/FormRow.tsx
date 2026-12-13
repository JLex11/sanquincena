import { Platform } from 'nitro-ui-core'
import { View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { useTheme } from '../../theme/tokens'
import { useAdaptiveLayout } from './Adaptive'

interface FormRowProps {
  first: ReactNode
  second: ReactNode
  gap?: number
  minimum?: number
}

/** The sheet's inner width (after its own insets and padding) decides when to wrap. */
export function FormRow({ first, second, gap, minimum = 272 }: FormRowProps) {
  const { adaptive } = useAdaptiveLayout()
  const { fontScale, spacing } = useTheme()
  if (Platform.OS !== 'android')
    return (
      <>
        {first}
        {second}
      </>
    )

  const separation = gap ?? spacing.lg
  // Keep the same two native parents when rotating, even with a focused input.
  const cell = adaptive
    ? {
        width: Math.ceil(minimum * Math.max(1, fontScale)),
        flexGrow: 1,
        flexShrink: 1,
        gap: separation,
      }
    : { gap: separation }
  return (
    <View
      layout={{
        flexDirection: adaptive ? 'row' : 'column',
        flexWrap: adaptive ? 'wrap' : 'nowrap',
        gap: separation,
      }}
    >
      <View layout={cell}>{first}</View>
      <View layout={cell}>{second}</View>
    </View>
  )
}
