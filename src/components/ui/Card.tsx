import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimationCurve,
  TapGestureRecognizer,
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

export type CardVariant = 'surface' | 'low' | 'container' | 'warning' | 'error';

export interface CardProps {
  children?: ReactNode;
  variant?: CardVariant;
  padding?: number;
  elevated?: boolean;
  onPress?: () => void;
  layout?: LayoutProps;
  style?: ViewStyleProps;
}

export function Card({
  children,
  variant = 'surface',
  padding,
  elevated = false,
  onPress,
  layout,
  style,
}: CardProps) {
  const { colors, radii, spacing, motion, isDark } = useTheme();
  const viewRef = useRef<ViewRef | null>(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(
    () => (onPress ? [tapGesture] : undefined),
    [onPress, tapGesture],
  );

  useEffect(() => {
    tapGesture.isEnabled = Boolean(onPress);
    tapGesture.onTap = () => {
      const cb = onPressRef.current;
      if (!cb) return;
      const view = viewRef.current;
      if (view) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(0.985, 0.985, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.45);
      }
      cb();
    };
  }, [onPress, tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

  let background = colors.surface;
  let borderColor = colors.outlineVariant;

  switch (variant) {
    case 'low':
      background = colors.surfaceContainerLow;
      borderColor = colors.outlineVariant;
      break;
    case 'container':
      background = colors.surfaceContainer;
      borderColor = colors.outlineVariant;
      break;
    case 'warning':
      background = colors.warningContainer;
      borderColor = colors.warning;
      break;
    case 'error':
      background = colors.errorContainer;
      borderColor = colors.error;
      break;
    case 'surface':
    default:
      background = colors.surface;
      borderColor = colors.outlineVariant;
      break;
  }

  const shadow = elevated
    ? safeBoxShadow([
        {
          offsetX: 0,
          offsetY: 2,
          blurRadius: 8,
          color: isDark ? '#00000040' : '#00000012',
        },
      ])
    : undefined;

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        padding: padding ?? spacing.lg,
        ...hairlineBorderLayout(1),
        ...layout,
      }}
      style={{
        background,
        cornerRadius: radii.lg,
        ...hairlineBorderStyle(colors, borderColor),
        ...(shadow ? { boxShadow: shadow } : {}),
        ...style,
      }}
    >
      {children}
    </View>
  );
}
