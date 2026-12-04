import { type ReactNode } from 'react';
import { Text, View } from 'nitro-ui-renderer';
import { SheetFormLayout, TextField } from '../../components/ui';
import { useTheme } from '../../theme/tokens';

export function FormLayout({
  title,
  subtitle,
  close,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  close: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SheetFormLayout
      title={title}
      subtitle={subtitle}
      onClose={close}
      footer={footer}
    >
      {children}
    </SheetFormLayout>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  multiline = false,
  error,
  hint,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  error?: string;
  hint?: string;
  suffix?: string;
}) {
  return (
    <TextField
      label={label}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      multiline={multiline}
      error={error}
      hint={hint}
      suffix={suffix}
    />
  );
}

export function FormMessage({
  text,
  error = false,
}: {
  text: string;
  error?: boolean;
}) {
  const { colors, typography } = useTheme();
  return (
    <View>
      <Text
        color={error ? colors.error : colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
      >
        {text}
      </Text>
    </View>
  );
}
