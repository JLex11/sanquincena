import {
  Text,
  TextInput,
  type TextInputChange,
  type TextInputEdit,
  type TextInputRef,
  View,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../../theme/tokens'
import { type FieldQuickAction, QuickActionMenu, QuickActionTrigger } from './FieldQuickSelect'
import { useAccessibility } from './useAccessibility'

export type { FieldQuickAction } from './FieldQuickSelect'

export interface TextFieldProps {
  label?: string
  value: string
  onChangeText: (text: string) => void
  onBeforeTextChange?: (edit: TextInputEdit) => string
  placeholder?: string
  error?: string
  hint?: string
  suffix?: string
  multiline?: boolean
  minHeight?: number
  accessibilityLabel?: string
  syncFromProp?: boolean
  dimmed?: boolean
  quickActions?: ReadonlyArray<FieldQuickAction>
  layout?: LayoutProps
}

export function TextField({
  label,
  value,
  onChangeText,
  onBeforeTextChange,
  placeholder,
  error,
  hint,
  suffix,
  multiline = false,
  minHeight,
  accessibilityLabel,
  syncFromProp = true,
  dimmed = false,
  quickActions,
  layout,
}: TextFieldProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const inputRef = useRef<TextInputRef | null>(null)
  const [initialDefaultValue] = useState(() => value)
  const lastSyncedRef = useRef<string>(initialDefaultValue)
  const onChangeTextRef = useRef(onChangeText)
  onChangeTextRef.current = onChangeText
  const [quickActionsOpen, setQuickActionsOpen] = useState(false)

  useAccessibility(inputRef, accessibilityLabel ?? label, 'text', true, false, () => {})

  useEffect(() => {
    if (!syncFromProp) return
    if (value !== lastSyncedRef.current) {
      lastSyncedRef.current = value
      inputRef.current?.setText(value)
    }
  }, [value, syncFromProp])

  const handleTextChanged = useCallback((change: TextInputChange) => {
    if (change.markedTextRange !== undefined) return
    lastSyncedRef.current = change.text
    setQuickActionsOpen(false)
    onChangeTextRef.current(change.text)
  }, [])

  const resolvedHeight = minHeight ?? (multiline ? 160 : 48)
  const hasQuickActions = quickActions !== undefined && quickActions.length > 0
  const inputRow = suffix !== undefined || hasQuickActions

  return (
    <View layout={{ gap: spacing.xs, ...layout }} style={{ opacity: dimmed ? 0.55 : 1 }}>
      {label ? (
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
        >
          {label}
        </Text>
      ) : null}

      <View
        layout={{
          flexDirection: inputRow ? 'row' : 'column',
          alignItems: inputRow ? 'center' : 'stretch',
          justifyContent: 'center',
          minHeight: resolvedHeight,
          paddingHorizontal: spacing.md,
          gap: inputRow ? spacing.xs : 0,
          ...hairlineBorderLayout(1),
        }}
        style={{
          background: colors.surfaceContainerLow,
          cornerRadius: radii.md,
          ...hairlineBorderStyle(colors, error ? colors.error : colors.outlineVariant),
        }}
      >
        <TextInput
          ref={inputRef}
          defaultValue={initialDefaultValue}
          placeholder={placeholder}
          multiline={multiline}
          onBeforeTextChange={onBeforeTextChange}
          onTextChanged={handleTextChanged}
          layout={{
            ...(inputRow ? { flex: 1 } : {}),
            height: multiline ? Math.max(120, resolvedHeight - 8) : 44,
          }}
        />
        {hasQuickActions ? (
          <QuickActionTrigger
            actions={quickActions}
            open={quickActionsOpen}
            onToggle={() => setQuickActionsOpen((prev) => !prev)}
            accessibilityLabel={`${accessibilityLabel ?? label ?? 'Campo'}: abrir opciones rápidas`}
          />
        ) : null}
        {suffix ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            {suffix}
          </Text>
        ) : null}
      </View>

      {hasQuickActions && quickActionsOpen ? (
        <QuickActionMenu
          actions={quickActions}
          onSelect={(action) => {
            action.onPress()
            setQuickActionsOpen(false)
          }}
        />
      ) : null}

      {error ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {error}
        </Text>
      ) : hint ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  )
}
