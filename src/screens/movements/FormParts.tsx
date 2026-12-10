import { Text, View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { type FieldKeyboardType, SheetFormLayout, TextField } from '../../components/ui'
import { useTheme } from '../../theme/tokens'

export function FormLayout({
  title,
  subtitle,
  close,
  footer,
  children,
}: {
  title: string
  subtitle?: string
  close: () => void
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <SheetFormLayout title={title} subtitle={subtitle} onClose={close} footer={footer}>
      {children}
    </SheetFormLayout>
  )
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  multiline = false,
  error,
  hint,
  suffix,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  keyboardType?: FieldKeyboardType
  multiline?: boolean
  error?: string
  hint?: string
  suffix?: string
}) {
  return (
    <TextField
      label={label}
      value={value}
      keyboardType={keyboardType}
      onChangeText={onChange}
      placeholder={placeholder}
      multiline={multiline}
      error={error}
      hint={hint}
      suffix={suffix}
    />
  )
}

export function FormMessage({ text, error = false }: { text: string; error?: boolean }) {
  const { colors, typography } = useTheme()
  return (
    <View>
      <Text
        color={error ? colors.error : colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        fontWeight={typography.bodySm.fontWeight}
        lineHeight={typography.bodySm.lineHeight}
      >
        {text}
      </Text>
    </View>
  )
}
