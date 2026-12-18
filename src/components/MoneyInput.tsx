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
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { applyCopTextEdit, parseCopDigits } from '../domain/format'
import { applyFieldKeyboardType } from '../native/keyboardType'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../theme/tokens'
import { Button } from './ui/Button'
import { type FieldQuickAction, QuickActionMenu, QuickActionTrigger } from './ui/FieldQuickSelect'
import { useAccessibility } from './ui/useAccessibility'
import { usePressFeedback } from './ui/usePressFeedback'

export interface MoneyInputHandle {
  setAmount: (amount: number) => void
  focus: () => boolean
  blur: () => boolean
  readonly nativeInput: TextInputRef | null
}

export interface MoneyInputProps {
  /** Balance reconciliation only. The native editor still handles unsigned digits. */
  allowNegative?: boolean
  value: number
  onChangeValue: (amount: number) => void
  onEmptyChange?: (empty: boolean) => void
  label?: string
  accessibilityLabel?: string
  accessibilityIdentifier?: string
  hint?: string
  error?: string
  placeholder?: string
  maxDigits?: number
  initialEmptyIfZero?: boolean
  autoFocus?: boolean
  hideClear?: boolean
  /** For a labeled amount row that already supplies its own surface. */
  inline?: boolean
  dimmed?: boolean
  quickActions?: ReadonlyArray<FieldQuickAction>
  compactQuickActions?: boolean
  onQuickActionsOpenChange?: (open: boolean) => void
  quickActionsResetKey?: string
  ref?: Ref<MoneyInputHandle>
  layout?: LayoutProps
}

function formatAmountForInput(
  amount: number,
  maxDigits: number,
  initialEmptyIfZero: boolean,
): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return initialEmptyIfZero ? '' : '0'
  }
  return applyCopTextEdit('', String(Math.round(amount)), maxDigits)
}

export function MoneyInput({
  value: amount,
  onChangeValue: changeAmount,
  allowNegative = false,
  onEmptyChange,
  label,
  accessibilityLabel,
  accessibilityIdentifier,
  hint,
  error,
  placeholder = '0',
  maxDigits = 12,
  initialEmptyIfZero = true,
  autoFocus = false,
  hideClear = false,
  inline = false,
  dimmed = false,
  quickActions,
  compactQuickActions = false,
  onQuickActionsOpenChange,
  quickActionsResetKey,
  ref,
  layout,
}: MoneyInputProps) {
  const negative = allowNegative && amount < 0
  const value = negative ? -amount : amount
  const onChangeValue = (next: number) => changeAmount(negative && next ? -next : next)
  const { colors, radii, spacing, typography, fonts } = useTheme()
  const nativeRef = useRef<TextInputRef | null>(null)
  useAccessibility(
    nativeRef,
    accessibilityLabel ?? (negative ? `${label ?? 'Saldo'}, negativo` : label),
    'text',
    true,
    false,
    () => {},
    accessibilityIdentifier,
  )

  // Amounts are integer COP: always open the numeric keyboard.
  useLayoutEffect(() => {
    applyFieldKeyboardType(nativeRef.current, 'numeric')
  }, [])

  const [initialDefaultValue] = useState(() =>
    formatAmountForInput(value, maxDigits, initialEmptyIfZero),
  )
  const triggerRef = useRef<ViewRef | null>(null)
  const [quickActionsOpen, setQuickActionsOpen] = useState(false)
  const lastSyncedTextRef = useRef<string>(initialDefaultValue)
  const latestValueRef = useRef<number>(Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0)
  const pendingValuesRef = useRef<number[]>([])
  const onChangeValueRef = useRef(onChangeValue)
  onChangeValueRef.current = onChangeValue
  const onEmptyChangeRef = useRef(onEmptyChange)
  onEmptyChangeRef.current = onEmptyChange
  const onQuickActionsOpenChangeRef = useRef(onQuickActionsOpenChange)
  onQuickActionsOpenChangeRef.current = onQuickActionsOpenChange
  const previousQuickActionsResetKey = useRef(quickActionsResetKey)

  useEffect(() => {
    if (previousQuickActionsResetKey.current !== quickActionsResetKey) {
      previousQuickActionsResetKey.current = quickActionsResetKey
      setQuickActionsOpen(false)
      onQuickActionsOpenChangeRef.current?.(false)
    }
  }, [quickActionsResetKey])

  const handleBeforeTextChange = useCallback(
    (edit: TextInputEdit) => applyCopTextEdit(edit.text, edit.proposedText, maxDigits),
    [maxDigits],
  )

  const handleTextChanged = useCallback((change: TextInputChange) => {
    // iOS needs native composition until the IME commits; Android reports a
    // marked range continuously and ignoring it drops Gboard characters.
    if (Platform.OS === 'ios' && change.markedTextRange !== undefined) {
      return
    }
    lastSyncedTextRef.current = change.text
    setQuickActionsOpen(false)
    onQuickActionsOpenChangeRef.current?.(false)
    const parsed = parseCopDigits(change.text)
    onEmptyChangeRef.current?.(change.text === '')
    if (parsed !== latestValueRef.current) {
      latestValueRef.current = parsed
      pendingValuesRef.current.push(parsed)
      onChangeValueRef.current(parsed)
    }
  }, [])

  useEffect(() => {
    const normalized = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
    // React can commit a prior keystroke after native input has already advanced.
    // Ignore those echoes; only a genuinely external value may replace the field.
    if (normalized !== latestValueRef.current && pendingValuesRef.current.includes(normalized)) {
      return
    }
    pendingValuesRef.current = []
    latestValueRef.current = normalized
    const nextText = formatAmountForInput(normalized, maxDigits, initialEmptyIfZero)
    if (lastSyncedTextRef.current === nextText) {
      return
    }
    // A zero typed down to nothing stays empty (placeholder shows the hint).
    if (normalized === 0 && lastSyncedTextRef.current === '') {
      return
    }
    // Numeric keyboards can bypass the renderer's edit transform (key-down
    // edits under a composing span), leaving raw digits on screen. Re-apply
    // the formatted text; the native setText defers while composing.
    lastSyncedTextRef.current = nextText
    nativeRef.current?.setText(nextText)
  }, [value, maxDigits, initialEmptyIfZero])

  useEffect(() => {
    if (autoFocus) {
      nativeRef.current?.focus()
    }
  }, [autoFocus])

  useImperativeHandle(
    ref,
    () => ({
      setAmount(amount: number) {
        const normalized = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0
        const nextText = formatAmountForInput(normalized, maxDigits, initialEmptyIfZero)
        lastSyncedTextRef.current = nextText
        latestValueRef.current = normalized
        pendingValuesRef.current = []
        nativeRef.current?.setText(nextText)
      },
      focus() {
        return nativeRef.current?.focus() ?? false
      },
      blur() {
        return nativeRef.current?.blur() ?? false
      },
      get nativeInput() {
        return nativeRef.current
      },
    }),
    [maxDigits, initialEmptyIfZero],
  )

  const clearInput = useCallback(() => {
    const nextText = initialEmptyIfZero ? '' : '0'
    lastSyncedTextRef.current = nextText
    latestValueRef.current = 0
    pendingValuesRef.current = [0]
    nativeRef.current?.setText(nextText)
    onChangeValueRef.current(0)
    onEmptyChangeRef.current?.(nextText === '')
  }, [initialEmptyIfZero])

  const showClear = !hideClear && !dimmed && Number.isFinite(value) && value > 0
  const { viewRef: clearButtonRef, gestureRecognizers: clearRecognizers } = usePressFeedback({
    enabled: showClear,
    onPress: clearInput,
    pressedScale: 0.9,
  })
  useAccessibility(
    clearButtonRef,
    label ? `Limpiar ${label}` : 'Limpiar monto',
    'button',
    showClear,
    false,
    clearInput,
  )

  return (
    <View
      layout={{
        gap: spacing.xs,
        ...layout,
      }}
      style={{ opacity: dimmed ? 0.55 : 1 }}
    >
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
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: inline ? 44 : 48,
          paddingHorizontal: inline ? 0 : spacing.md,
          gap: inline ? 0 : spacing.xs,
          ...(!inline && hairlineBorderLayout(1)),
        }}
        style={
          inline
            ? undefined
            : {
                background: colors.surfaceContainerLow,
                cornerRadius: radii.md,
                ...hairlineBorderStyle(colors, error ? colors.error : colors.outlineVariant),
              }
        }
      >
        <Text
          color={colors.onSurfaceVariant}
          font={fonts.tabularBold}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
        >
          {negative ? '−$' : '$'}
        </Text>

        <TextInput
          ref={nativeRef}
          defaultValue={initialDefaultValue}
          placeholder={placeholder}
          onBeforeTextChange={handleBeforeTextChange}
          onTextChanged={handleTextChanged}
          layout={{
            flex: 1,
            height: 44,
          }}
        />

        {!inline && compactQuickActions ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
          >
            COP
          </Text>
        ) : null}
        {quickActions && quickActions.length > 0 ? (
          <QuickActionTrigger
            actions={quickActions}
            open={quickActionsOpen}
            triggerRef={triggerRef}
            onToggle={() => {
              nativeRef.current?.blur()
              const next = !quickActionsOpen
              setQuickActionsOpen(next)
              onQuickActionsOpenChange?.(next)
            }}
            inline={compactQuickActions}
            accessibilityLabel={`${label ?? 'Monto'}: abrir opciones rápidas`}
          />
        ) : null}

        {showClear ? (
          <View
            ref={clearButtonRef}
            gestureRecognizers={clearRecognizers}
            isUserInteractionEnabled
            layout={{
              width: 44,
              height: 44,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: spacing.xs,
            }}
          >
            <View
              isUserInteractionEnabled={false}
              layout={{
                width: 24,
                height: 24,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              style={{
                background: colors.surfaceContainerHigh,
                cornerRadius: radii.full,
              }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight="bold"
              >
                ×
              </Text>
            </View>
          </View>
        ) : null}

        {allowNegative && value > 0 ? (
          <Button
            title="±"
            accessibilityLabel={negative ? 'Cambiar a saldo positivo' : 'Cambiar a saldo negativo'}
            size="sm"
            variant="ghost"
            onPress={() => changeAmount(-amount)}
          />
        ) : !inline && !compactQuickActions ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
          >
            COP
          </Text>
        ) : null}
      </View>

      {quickActions && quickActions.length > 0 ? (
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
