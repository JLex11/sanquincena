import { Text, View } from 'nitro-ui-renderer';
import {
  type LayoutProps,
  type ViewStyleProps,
  useTheme,
} from '../../theme/tokens';

export type BadgeTone = 'neutral' | 'primary' | 'warning' | 'error';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  size?: BadgeSize;
  tabular?: boolean;
  layout?: LayoutProps;
  style?: ViewStyleProps;
}

export function Badge({
  label,
  tone = 'neutral',
  size = 'sm',
  tabular = false,
  layout,
  style,
}: BadgeProps) {
  const { colors, radii, spacing, typography, fonts } = useTheme();

  let background = colors.surfaceContainer;
  let textColor = colors.onSurfaceVariant;

  switch (tone) {
    case 'primary':
      background = colors.primaryContainer;
      textColor = colors.onPrimaryContainer;
      break;
    case 'warning':
      background = colors.warningContainer;
      textColor = colors.onWarningContainer;
      break;
    case 'error':
      background = colors.errorContainer;
      textColor = colors.onErrorContainer;
      break;
    case 'neutral':
    default:
      background = colors.surfaceContainer;
      textColor = colors.onSurfaceVariant;
      break;
  }

  const textScale = size === 'sm' ? typography.labelSm : typography.labelMd;

  return (
    <View
      layout={{
        alignSelf: 'flex-start',
        paddingHorizontal: size === 'sm' ? spacing.sm : 10,
        paddingVertical: size === 'sm' ? 3 : 4,
        ...layout,
      }}
      style={{
        background,
        cornerRadius: radii.sm,
        ...style,
      }}
    >
      {tabular ? (
        <Text
          color={textColor}
          font={fonts.tabularBold}
          fontSize={textScale.fontSize}
          lineHeight={textScale.lineHeight}
          numberOfLines={1}
        >
          {label}
        </Text>
      ) : (
        <Text
          color={textColor}
          fontSize={textScale.fontSize}
          lineHeight={textScale.lineHeight}
          fontWeight={textScale.fontWeight}
          numberOfLines={1}
        >
          {label}
        </Text>
      )}
    </View>
  );
}
