import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimationCurve,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer';
import {
  type LayoutProps,
  type ViewStyleProps,
  hairlineBorderLayout,
  hairlineBorderStyle,
  safeBoxShadow,
  useTheme,
} from '../../theme/tokens';
import { useAccessibility } from './useAccessibility';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  fullWidth?: boolean;
  layout?: LayoutProps;
  style?: ViewStyleProps;
}

interface SegmentItemProps<T extends string> {
  option: SegmentedOption<T>;
  selected: boolean;
  fullWidth: boolean;
  onSelect: (value: T) => void;
}

function SegmentItem<T extends string>({
  option,
  selected,
  fullWidth,
  onSelect,
}: SegmentItemProps<T>) {
  const { colors, isDark, radii, spacing, typography, motion } = useTheme();
  const itemRef = useRef<ViewRef | null>(null);
  const onSelectRef = useRef(onSelect);
  const valueRef = useRef(option.value);
  onSelectRef.current = onSelect;
  valueRef.current = option.value;
  useAccessibility(itemRef, `${option.label}${selected ? ', seleccionado' : ''}`, 'button', true, false, () => onSelectRef.current(valueRef.current));

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture]);

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = itemRef.current;
      if (view) {
        view
          .animate(motion.stateChange, AnimationCurve.EaseOut, () => {
            view.setScale(0.97, 0.97, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.45);
      }
      onSelectRef.current(valueRef.current);
    };
  }, [tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

  const activeShadow = selected
    ? safeBoxShadow([
        {
          offsetX: 0,
          offsetY: 1,
          blurRadius: 3,
          color: isDark ? '#00000038' : '#00000010',
        },
      ])
    : undefined;

  return (
    <View
      ref={itemRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        ...(fullWidth ? { flex: 1 } : {}),
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 38,
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
      }}
      style={{
        cornerRadius: radii.full,
        ...(selected
          ? {
              background: colors.surface,
              ...(activeShadow ? { boxShadow: activeShadow } : {}),
            }
          : {}),
      }}
    >
      <Text
        color={selected ? colors.onSurface : colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={selected ? 'semibold' : typography.labelMd.fontWeight}
        numberOfLines={1}
      >
        {option.label}
      </Text>
    </View>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  fullWidth = false,
  layout,
  style,
}: SegmentedControlProps<T>) {
  const { colors, radii, spacing } = useTheme();

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        padding: spacing.xs,
        gap: spacing.xs,
        ...(fullWidth ? { width: '100%' } : { alignSelf: 'flex-start' }),
        ...hairlineBorderLayout(1),
        ...layout,
      }}
      style={{
        background: colors.surfaceContainer,
        cornerRadius: radii.full,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
        ...style,
      }}
    >
      {options.map((option) => (
        <SegmentItem
          key={option.value}
          option={option}
          selected={option.value === value}
          fullWidth={fullWidth}
          onSelect={onChange}
        />
      ))}
    </View>
  );
}
