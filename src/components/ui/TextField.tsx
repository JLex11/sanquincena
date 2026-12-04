import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimationCurve,
  TapGestureRecognizer,
  Text,
  TextInput,
  type TextInputChange,
  type TextInputEdit,
  type TextInputRef,
  View,
  type ViewRef,
} from 'nitro-ui-renderer';
import {
  type LayoutProps,
  hairlineBorderLayout,
  hairlineBorderStyle,
  useTheme,
} from '../../theme/tokens';
import { useAccessibility } from './useAccessibility';

export interface FieldQuickAction {
  readonly label: string;
  readonly active?: boolean;
  readonly onPress: () => void;
}

interface QuickChipProps {
  label: string;
  active?: boolean;
  onPress: () => void;
}

function QuickChip({ label, active = false, onPress }: QuickChipProps) {
  const { colors, motion, radii, spacing, typography } = useTheme();
  const chipRef = useRef<ViewRef | null>(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  useAccessibility(
    chipRef,
    `${label}${active ? ', seleccionado' : ''}`,
    'button',
    true,
    active,
    () => onPressRef.current(),
  );

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture]);

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = chipRef.current;
      if (view) {
        view
          .animate(motion.stateChange * 0.45, AnimationCurve.EaseOut, () => {
            view.setScale(0.95, 0.95, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.4);
      }
      onPressRef.current();
    };
  }, [tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

  return (
    <View
      ref={chipRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        minHeight: 30,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
        alignItems: 'center',
        justifyContent: 'center',
        ...hairlineBorderLayout(1),
      }}
      style={{
        background: active ? colors.primaryContainer : colors.surface,
        cornerRadius: radii.full,
        ...hairlineBorderStyle(
          colors,
          active ? colors.primary : colors.outlineVariant,
        ),
      }}
    >
      <Text
        color={active ? colors.primary : colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

export function QuickActionsRow({
  actions,
}: {
  actions: ReadonlyArray<FieldQuickAction>;
}) {
  const { spacing } = useTheme();
  if (actions.length === 0) return null;
  return (
    <View
      layout={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.xs,
        paddingTop: 2,
      }}
    >
      {actions.map((action) => (
        <QuickChip
          key={action.label}
          label={action.label}
          active={action.active}
          onPress={action.onPress}
        />
      ))}
    </View>
  );
}

export interface TextFieldProps {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  onBeforeTextChange?: (edit: TextInputEdit) => string;
  placeholder?: string;
  error?: string;
  hint?: string;
  suffix?: string;
  multiline?: boolean;
  minHeight?: number;
  accessibilityLabel?: string;
  syncFromProp?: boolean;
  dimmed?: boolean;
  quickActions?: ReadonlyArray<FieldQuickAction>;
  layout?: LayoutProps;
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
  const { colors, radii, spacing, typography } = useTheme();
  const inputRef = useRef<TextInputRef | null>(null);
  const [initialDefaultValue] = useState(() => value);
  const lastSyncedRef = useRef<string>(initialDefaultValue);
  const onChangeTextRef = useRef(onChangeText);
  onChangeTextRef.current = onChangeText;

  useAccessibility(
    inputRef,
    accessibilityLabel ?? label,
    'text',
    true,
    false,
    () => {},
  );

  useEffect(() => {
    if (!syncFromProp) return;
    if (value !== lastSyncedRef.current) {
      lastSyncedRef.current = value;
      inputRef.current?.setText(value);
    }
  }, [value, syncFromProp]);

  const handleTextChanged = useCallback((change: TextInputChange) => {
    if (change.markedTextRange !== undefined) return;
    lastSyncedRef.current = change.text;
    onChangeTextRef.current(change.text);
  }, []);

  const resolvedHeight = minHeight ?? (multiline ? 160 : 48);

  return (
    <View
      layout={{ gap: spacing.xs, ...layout }}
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
          flexDirection: suffix ? 'row' : 'column',
          alignItems: suffix ? 'center' : 'stretch',
          justifyContent: 'center',
          minHeight: resolvedHeight,
          paddingHorizontal: spacing.md,
          gap: suffix ? spacing.xs : 0,
          ...hairlineBorderLayout(1),
        }}
        style={{
          background: colors.surfaceContainerLow,
          cornerRadius: radii.md,
          ...hairlineBorderStyle(
            colors,
            error ? colors.error : colors.outlineVariant,
          ),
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
            ...(suffix ? { flex: 1 } : {}),
            height: multiline ? Math.max(120, resolvedHeight - 8) : 44,
          }}
        />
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

      {quickActions && quickActions.length > 0 ? (
        <QuickActionsRow actions={quickActions} />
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
  );
}
