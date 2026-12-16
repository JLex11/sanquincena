import { Platform } from 'nitro-ui-core'
import {
  Text,
  TextInput,
  type TextInputChange,
  type TextInputEdit,
  type TextInputRef,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { IconName } from '../../assets/icons'
import { applyFieldKeyboardType, type FieldKeyboardType } from '../../native/keyboardType'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../../theme/tokens'
import { Button } from './Button'
import { type FieldQuickAction, QuickActionMenu, QuickActionTrigger } from './FieldQuickSelect'
import { useAccessibility } from './useAccessibility'

export type { FieldKeyboardType } from '../../native/keyboardType'
export type { FieldQuickAction } from './FieldQuickSelect'

export interface TextFieldProps {
  label?: string
  value: string
  onChangeText: (text: string) => void
  /** Software keyboard to open. `'numeric'` for integer entry, `'decimal'` for rates/hours. */
  keyboardType?: FieldKeyboardType
  onBeforeTextChange?: (edit: TextInputEdit) => string
  placeholder?: string
  error?: string
  hint?: string
  suffix?: string
  multiline?: boolean
  minHeight?: number
  accessibilityLabel?: string
  accessibilityIdentifier?: string
  syncFromProp?: boolean
  dimmed?: boolean
  quickActions?: ReadonlyArray<FieldQuickAction>
  quickActionIcon?: IconName
  quickActionLabel?: string
  compactQuickActions?: boolean
  onQuickActionsOpenChange?: (open: boolean) => void
  layout?: LayoutProps
  /** Native input, for focusing/blurring from the owner. */
  inputRef?: RefObject<TextInputRef | null>
}

export function TextField({
  label,
  value,
  onChangeText,
  keyboardType = 'default',
  onBeforeTextChange,
  placeholder,
  error,
  hint,
  suffix,
  multiline = false,
  minHeight,
  accessibilityLabel,
  accessibilityIdentifier,
  syncFromProp = true,
  dimmed = false,
  quickActions,
  quickActionIcon,
  quickActionLabel,
  compactQuickActions = false,
  onQuickActionsOpenChange,
  layout,
  inputRef: externalInputRef,
}: TextFieldProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const internalInputRef = useRef<TextInputRef | null>(null)
  const inputRef = externalInputRef ?? internalInputRef
  const [initialDefaultValue] = useState(() => value)
  const lastSyncedRef = useRef<string>(initialDefaultValue)
  const onChangeTextRef = useRef(onChangeText)
  onChangeTextRef.current = onChangeText
  const onQuickActionsOpenChangeRef = useRef(onQuickActionsOpenChange)
  onQuickActionsOpenChangeRef.current = onQuickActionsOpenChange
  const triggerRef = useRef<ViewRef | null>(null)
  const [quickActionsOpen, setQuickActionsOpen] = useState(false)

  useAccessibility(
    inputRef,
    accessibilityLabel ?? label,
    'text',
    true,
    false,
    () => {},
    accessibilityIdentifier,
  )

  useLayoutEffect(() => {
    applyFieldKeyboardType(inputRef.current, keyboardType)
  }, [inputRef, keyboardType])

  useEffect(() => {
    if (!syncFromProp) return
    if (value !== lastSyncedRef.current) {
      lastSyncedRef.current = value
      inputRef.current?.setText(value)
    }
  }, [inputRef, value, syncFromProp])

  const handleTextChanged = useCallback((change: TextInputChange) => {
    // iOS needs native composition until the IME commits; Android reports a
    // marked range continuously and ignoring it drops Gboard characters.
    if (Platform.OS === 'ios' && change.markedTextRange !== undefined) return
    lastSyncedRef.current = change.text
    setQuickActionsOpen(false)
    onQuickActionsOpenChangeRef.current?.(false)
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
        {suffix && compactQuickActions ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            {suffix}
          </Text>
        ) : null}
        {hasQuickActions ? (
          <QuickActionTrigger
            actions={quickActions}
            icon={quickActionIcon}
            fallbackLabel={quickActionLabel}
            triggerRef={triggerRef}
            inline={compactQuickActions}
            showActiveLabel={!compactQuickActions}
            open={quickActionsOpen}
            onToggle={() => {
              inputRef.current?.blur()
              const next = !quickActionsOpen
              setQuickActionsOpen(next)
              onQuickActionsOpenChange?.(next)
            }}
            accessibilityLabel={`${accessibilityLabel ?? label ?? 'Campo'}: abrir opciones rápidas`}
          />
        ) : null}
        {suffix && !compactQuickActions ? (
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

      {hasQuickActions ? (
        compactQuickActions ? (
          quickActionsOpen ? (
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              {quickActions.map((action) => (
                <Button
                  key={action.label}
                  title={action.label}
                  size="sm"
                  variant={action.active ? 'tonal' : 'subtle'}
                  disabled={action.disabled}
                  accessibilityLabel={`${action.label}${action.active ? ', seleccionado' : ''}`}
                  onPress={() => {
                    action.onPress()
                    setQuickActionsOpen(false)
                    onQuickActionsOpenChange?.(false)
                  }}
                />
              ))}
            </View>
          ) : null
        ) : (
          <QuickActionMenu
            actions={quickActions}
            open={quickActionsOpen}
            anchorRef={triggerRef}
            onDismiss={() => {
              setQuickActionsOpen(false)
              onQuickActionsOpenChange?.(false)
            }}
            onSelect={(action) => {
              action.onPress()
              setQuickActionsOpen(false)
              onQuickActionsOpenChange?.(false)
            }}
          />
        )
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
