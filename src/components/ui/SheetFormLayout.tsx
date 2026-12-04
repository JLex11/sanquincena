import { type ReactNode } from 'react';
import {
  ScrollView,
  ScrollViewContent,
  View,
  useKeyboardInset,
  useSafeAreaInsets,
} from 'nitro-ui-renderer';
import { useTheme } from '../../theme/tokens';
import { SheetHeader } from './SheetHeader';

export interface SheetFormLayoutProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel?: string;
  showGrabber?: boolean;
  respectSafeAreaTop?: boolean;
  rightAction?: ReactNode;
  footer?: ReactNode;
  compactWhenKeyboardOpen?: boolean;
  bottomInset?: number;
  keyboardInset?: number;
  children: ReactNode;
}

export function SheetFormLayout({
  title,
  subtitle,
  onClose,
  closeLabel,
  showGrabber,
  respectSafeAreaTop = false,
  rightAction,
  footer,
  compactWhenKeyboardOpen = true,
  bottomInset: propBottomInset,
  keyboardInset: propKeyboardInset,
  children,
}: SheetFormLayoutProps) {
  const { colors, spacing } = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const measuredKeyboardInset = useKeyboardInset();
  const bottomInset = propBottomInset ?? safeAreaInsets.bottom;
  const keyboardInset = propKeyboardInset ?? measuredKeyboardInset;
  const keyboardOpen = compactWhenKeyboardOpen && keyboardInset > 0;

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <SheetHeader
        title={title}
        subtitle={subtitle}
        onClose={onClose}
        closeLabel={closeLabel}
        showGrabber={showGrabber}
        respectSafeAreaTop={respectSafeAreaTop}
        rightAction={rightAction}
      />

      <ScrollView
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        isNestedScrollingEnabled
        contentInsetAdjustmentBehavior="never"
      >
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: keyboardOpen ? spacing.md : spacing.lg,
            paddingBottom: footer
              ? spacing.md
              : Math.max(bottomInset, spacing.lg) + keyboardInset + spacing.lg,
            gap: keyboardOpen ? spacing.md : spacing.lg,
          }}
        >
          {children}
        </ScrollViewContent>
      </ScrollView>

      {footer ? (
        <View style={{ background: colors.background }}>
          <View
            layout={{ height: 1 }}
            style={{ background: colors.outlineVariant }}
          />
          <View
            layout={{
              paddingHorizontal: spacing.pageMargin,
              paddingTop: keyboardOpen ? spacing.sm : spacing.md,
              paddingBottom:
                (keyboardInset > 0 ? spacing.sm : Math.max(bottomInset, spacing.md)) +
                keyboardInset,
              gap: spacing.sm,
            }}
          >
            {footer}
          </View>
        </View>
      ) : null}
    </View>
  );
}
