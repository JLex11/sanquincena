import { type ReactNode } from 'react';
import { Text, View } from 'nitro-ui-renderer';
import { type LayoutProps, useTheme } from '../../theme/tokens';
import { Button } from './Button';
import { Card } from './Card';

export interface EmptyStateAction {
  label: string;
  onPress: () => void;
}

export interface EmptyStateCardProps {
  title: string;
  description: string;
  primaryAction?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  icon?: ReactNode;
  layout?: LayoutProps;
}

export function EmptyStateCard({
  title,
  description,
  primaryAction,
  secondaryAction,
  icon,
  layout,
}: EmptyStateCardProps) {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <Card variant="surface" padding={spacing.xl} layout={layout}>
      <View
        layout={{
          alignItems: 'center',
          gap: spacing.md,
        }}
      >
        {icon ? (
          <View
            layout={{
              width: 48,
              height: 48,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            style={{
              background: colors.primaryContainer,
              cornerRadius: radii.full,
            }}
          >
            {icon}
          </View>
        ) : null}

        <View layout={{ alignItems: 'center', gap: spacing.xs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            textAlign="center"
          >
            {title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
            textAlign="center"
          >
            {description}
          </Text>
        </View>

        {primaryAction || secondaryAction ? (
          <View
            layout={{
              width: '100%',
              gap: spacing.sm,
              marginTop: spacing.xs,
            }}
          >
            {primaryAction ? (
              <Button
                title={primaryAction.label}
                variant="primary"
                fullWidth
                onPress={primaryAction.onPress}
              />
            ) : null}
            {secondaryAction ? (
              <Button
                title={secondaryAction.label}
                variant="secondary"
                fullWidth
                onPress={secondaryAction.onPress}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </Card>
  );
}
