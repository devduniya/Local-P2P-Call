import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { colors, mix, radius, spacing, typography } from '../theme/theme';

type ButtonTone = 'primary' | 'secondary' | 'danger';

interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly tone?: ButtonTone;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}

const BUTTON_PALETTE: Record<ButtonTone, { background: string; pressed: string; label: string; border: string }> = {
  primary: { background: colors.accent, pressed: colors.accentPressed, label: colors.accentInk, border: colors.accent },
  secondary: { background: colors.surfaceRaised, pressed: colors.border, label: colors.text, border: colors.border },
  danger: { background: colors.danger, pressed: colors.dangerPressed, label: '#FFFFFF', border: colors.danger },
};

export function Button({ label, onPress, tone = 'primary', disabled = false, loading = false, style }: ButtonProps) {
  const inactive = disabled || loading;
  const palette = BUTTON_PALETTE[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed && !inactive ? palette.pressed : palette.background,
          borderColor: palette.border,
          opacity: disabled && !loading ? 0.5 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.label} />
      ) : (
        <Text style={[styles.buttonLabel, { color: palette.label }]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** A large, two-line action: the main thing a person can do on a screen. */
export function ActionTile({
  title,
  detail,
  tone = 'secondary',
  onPress,
}: {
  readonly title: string;
  readonly detail: string;
  readonly tone?: 'primary' | 'secondary';
  readonly onPress: () => void;
}) {
  const primary = tone === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={detail}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        primary ? styles.tilePrimary : styles.tileSecondary,
        pressed && styles.tilePressed,
      ]}
    >
      <View style={styles.tileText}>
        <Text style={[styles.tileTitle, { color: primary ? colors.accentInk : colors.text }]}>{title}</Text>
        <Text style={[styles.tileDetail, { color: primary ? colors.accentInk : colors.textMuted }]}>{detail}</Text>
      </View>
      <Chevron color={primary ? colors.accentInk : colors.textMuted} />
    </Pressable>
  );
}

/** A drawn right-pointing chevron. Avoids an icon dependency. */
export function Chevron({ color = colors.textMuted }: { readonly color?: string }) {
  return <View style={[styles.chevron, { borderColor: color }]} />;
}

export function SectionLabel({ children }: { readonly children: string }) {
  return (
    <Text style={styles.sectionLabel} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Divider() {
  return <View style={styles.divider} />;
}

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONE_COLORS: Record<Tone, string> = {
  neutral: colors.textMuted,
  info: colors.accent,
  success: colors.success,
  warning: colors.warning,
  danger: colors.danger,
};

export function StatusPill({ label, tone = 'neutral' }: { readonly label: string; readonly tone?: Tone }) {
  const color = TONE_COLORS[tone];
  return (
    <View
      style={[styles.pill, { backgroundColor: mix(colors.surface, color, 0.2), borderColor: mix(colors.surface, color, 0.5) }]}
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.pillDot, { backgroundColor: color }]} />
      <Text style={styles.pillLabel}>{label}</Text>
    </View>
  );
}

export function Banner({
  message,
  tone = 'info',
  children,
}: {
  readonly message: string;
  readonly tone?: Exclude<Tone, 'neutral' | 'success'>;
  readonly children?: ReactNode;
}) {
  const color = TONE_COLORS[tone];
  return (
    <View
      style={[styles.banner, { backgroundColor: mix(colors.surfaceRaised, color, 0.14), borderLeftColor: color }]}
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.bannerText}>{message}</Text>
      {children}
    </View>
  );
}

export function Card({ children, style }: { readonly children: ReactNode; readonly style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  maxLength,
  onSubmitEditing,
  style,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly placeholder: string;
  readonly keyboardType?: 'default' | 'number-pad' | 'decimal-pad';
  readonly maxLength?: number;
  readonly onSubmitEditing?: () => void;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, style]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmitEditing}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType}
        maxLength={maxLength}
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={colors.accent}
        style={[styles.input, focused && styles.inputFocused]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  buttonLabel: {
    fontFamily: typography.heading.fontFamily,
    fontSize: 16,
    letterSpacing: 0.2,
  },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 88,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  tilePrimary: {
    backgroundColor: colors.accent,
  },
  tileSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tilePressed: {
    opacity: 0.85,
  },
  tileText: {
    flex: 1,
    gap: spacing.xs,
  },
  tileTitle: {
    fontFamily: typography.title.fontFamily,
    fontSize: 20,
    lineHeight: 26,
  },
  tileDetail: {
    fontFamily: typography.caption.fontFamily,
    fontSize: 14,
    lineHeight: 19,
  },
  chevron: {
    width: 10,
    height: 10,
    borderTopWidth: 2,
    borderRightWidth: 2,
    transform: [{ rotate: '45deg' }],
    marginRight: spacing.xs,
  },
  sectionLabel: {
    ...typography.label,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  pillDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pillLabel: {
    color: colors.text,
    fontFamily: typography.heading.fontFamily,
    fontSize: 13,
  },
  banner: {
    borderRadius: radius.sm,
    borderLeftWidth: 3,
    padding: spacing.md,
    gap: spacing.sm,
  },
  bannerText: {
    ...typography.body,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  field: {
    gap: spacing.xs,
  },
  fieldLabel: {
    ...typography.caption,
    fontFamily: typography.heading.fontFamily,
    color: colors.text,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 52,
  },
  inputFocused: {
    borderColor: colors.accent,
  },
});
