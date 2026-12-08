import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useState, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IconSymbol, type IconSymbolName } from "@/components/ui/icon-symbol";
import { useColors } from "@/hooks/use-colors";
import { radius, readableOn, shadows, spacing, tap } from "@/lib/design-tokens";

type SurfaceProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** Rounded keepsake card with a gentle shadow. */
export function Surface({ children, style }: SurfaceProps) {
  const colors = useColors();
  return (
    <View
      style={[styles.surface, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}
    >
      {children}
    </View>
  );
}

export function Avatar({ initials, size = 48, online = false, avatarUrl }: { initials: string; size?: number; online?: boolean; avatarUrl?: string }) {
  const colors = useColors();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.soft }]}>
      {avatarUrl ? <Image source={{ uri: avatarUrl }} style={{ width: size, height: size, borderRadius: size / 2 }} /> : <Text style={[styles.avatarText, { color: colors.primary, fontSize: size * 0.34 }]}>{initials}</Text>}
      {online ? <View style={[styles.onlineDot, { backgroundColor: colors.success, borderColor: colors.surface }]} /> : null}
    </View>
  );
}

export function IconButton({ name, onPress, accessibilityLabel, tone = "neutral" }: { name: IconSymbolName; onPress?: () => void; accessibilityLabel: string; tone?: "neutral" | "primary" }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: tone === "primary" ? colors.primary : colors.surface, borderColor: tone === "primary" ? colors.primary : colors.border },
        pressed && styles.pressed,
      ]}
    >
      <IconSymbol name={name} size={20} color={tone === "primary" ? colors.onPrimary : colors.foreground} />
    </Pressable>
  );
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeading}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {action ? (
        <Pressable
          onPress={onAction}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={[styles.sectionAction, { color: colors.primary }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Pill({ label, color }: { label: string; color?: string }) {
  const colors = useColors();
  const backgroundColor = color ?? colors.soft;
  return (
    <View style={[styles.pill, { backgroundColor }]}>
      <Text style={[styles.pillText, { color: color ? readableOn(color) : colors.foreground }]}>{label}</Text>
    </View>
  );
}

type ButtonVariant = "primary" | "secondary" | "destructive";

export function PrimaryButton({
  label,
  onPress,
  icon,
  variant = "primary",
  disabled = false,
}: {
  label: string;
  onPress?: () => void;
  icon?: IconSymbolName;
  variant?: ButtonVariant;
  disabled?: boolean;
}) {
  const colors = useColors();
  const backgroundColor = variant === "primary" ? colors.primary : variant === "destructive" ? colors.error : colors.surface;
  const borderColor = variant === "secondary" ? colors.border : backgroundColor;
  const contentColor = variant === "secondary" ? colors.foreground : variant === "destructive" ? readableOn(colors.error) : colors.onPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.primaryButton,
        { backgroundColor, borderColor, opacity: disabled ? 0.55 : 1 },
        pressed && !disabled && styles.pressed,
      ]}
    >
      {icon ? <IconSymbol name={icon} size={18} color={contentColor} /> : null}
      <Text style={[styles.primaryButtonText, { color: contentColor }]}>{label}</Text>
    </Pressable>
  );
}

/** Quiet centered text button with a full 44px tap target. */
export function TextButton({ label, onPress, tone = "muted", style }: { label: string; onPress?: () => void; tone?: "muted" | "primary" | "error"; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const color = tone === "primary" ? colors.primary : tone === "error" ? colors.error : colors.muted;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.textButton, pressed && styles.pressed, style]}
    >
      <Text style={[styles.textButtonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Native-feeling bottom sheet: capped height, scrollable content, safe-area
 * bottom padding, and keyboard avoidance on iOS.
 */
export function BottomSheet({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.sheetBackdrop}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.sheetKeyboard}>
        <View style={[styles.sheet, shadows.sheet, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom + 16, 28) }, style]}>
          <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

export function SheetHeader({ eyebrow, title, onClose, style }: { eyebrow: string; title: string; onClose: () => void; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <View style={[styles.sheetHeaderRow, style]}>
      <View style={styles.sheetHeaderCopy}>
        <Text style={[styles.sheetEyebrow, { color: colors.primary }]}>{eyebrow}</Text>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>{title}</Text>
      </View>
      <IconButton name="xmark" accessibilityLabel="Close" onPress={onClose} />
    </View>
  );
}

export function BackHeader({ eyebrow, title, subtitle, onBack, titleSize = 28, eyebrowMb = 6, subtitleMt = 8 }: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  onBack: () => void;
  titleSize?: number;
  eyebrowMb?: number;
  subtitleMt?: number;
}) {
  const colors = useColors();
  return (
    <View style={styles.backHeader}>
      <IconButton name="chevron.left" accessibilityLabel="Go back" onPress={onBack} />
      <View style={styles.backHeaderCopy}>
        <Text style={[styles.backEyebrow, { color: colors.primary, marginBottom: eyebrowMb }]}>{eyebrow}</Text>
        <Text style={[styles.backTitle, { color: colors.foreground, fontSize: titleSize, lineHeight: titleSize + 6 }]}>{title}</Text>
        {subtitle ? <Text style={[styles.backSubtitle, { color: colors.muted, marginTop: subtitleMt }]}>{subtitle}</Text> : null}
      </View>
      <View style={{ width: tap.icon }} />
    </View>
  );
}

export function MoodOption({ label, emoji, selected, onPress, style, emojiStyle }: {
  label: string;
  emoji: string;
  selected: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  emojiStyle?: StyleProp<TextStyle>;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.moodOption, { backgroundColor: selected ? colors.soft : colors.surface, borderColor: selected ? colors.primary : colors.border }, style]}
    >
      <Text style={[styles.moodOptionEmoji, emojiStyle]}>{emoji}</Text>
      <Text style={[styles.moodOptionText, { color: colors.foreground }]}>{label}</Text>
    </Pressable>
  );
}

export function ScreenTitle({ eyebrow, title, subtitle, right }: { eyebrow?: string; title: string; subtitle?: string; right?: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.screenTitleRow}>
      <View style={styles.screenTitleCopy}>
        {eyebrow ? <Text style={[styles.eyebrow, { color: colors.primary }]}>{eyebrow.toUpperCase()}</Text> : null}
        <Text style={[styles.screenTitle, { color: colors.foreground }]}>{title}</Text>
        {subtitle ? <Text style={[styles.screenSubtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/** Single-line text field with focus ring. Forwards all TextInput props. */
export function HamiInput({ style, placeholderTextColor, ...rest }: TextInputProps) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={placeholderTextColor ?? colors.muted}
      selectionColor={colors.primary}
      onFocus={(event) => {
        setFocused(true);
        rest.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        rest.onBlur?.(event);
      }}
      style={[
        styles.input,
        {
          color: colors.foreground,
          backgroundColor: colors.surface,
          borderColor: focused ? colors.primary : colors.border,
        },
        style,
      ]}
      {...rest}
    />
  );
}

/** Password field with a show/hide eye toggle. Forwards all TextInput props. */
export function SecureInput({ style, ...rest }: TextInputProps) {
  const colors = useColors();
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.secureWrap}>
      <HamiInput
        style={[styles.secureInput, style]}
        {...rest}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? "Hide password" : "Show password"}
        onPress={() => setVisible((value) => !value)}
        style={({ pressed }) => [styles.secureToggle, pressed && styles.pressed]}
      >
        <IconSymbol name={visible ? "eye.slash" : "eye"} size={20} color={colors.muted} />
      </Pressable>
    </View>
  );
}

/** Multi-line text area. Forwards all TextInput props. */
export function HamiTextArea({ style, placeholderTextColor, ...rest }: TextInputProps) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      multiline
      placeholderTextColor={placeholderTextColor ?? colors.muted}
      selectionColor={colors.primary}
      onFocus={(event) => {
        setFocused(true);
        rest.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        rest.onBlur?.(event);
      }}
      style={[
        styles.textArea,
        {
          color: colors.foreground,
          backgroundColor: colors.surface,
          borderColor: focused ? colors.primary : colors.border,
        },
        style,
      ]}
      {...rest}
    />
  );
}

export function FieldLabel({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <Text style={[styles.fieldLabel, { color: colors.muted }]}>{children}</Text>;
}

export function FormError({ message }: { message?: string }) {
  const colors = useColors();
  if (!message) return null;
  return <Text style={[styles.formError, { color: colors.error }]}>{message}</Text>;
}

/** Tappable settings/feature row with icon well, title, detail, chevron. */
export function ActionRow({ icon, title, detail, onPress }: { icon: string; title: string; detail?: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionRow,
        shadows.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.actionIcon, { backgroundColor: colors.soft }]}>
        <Text style={[styles.actionIconText, { color: colors.primary }]}>{icon}</Text>
      </View>
      <View style={styles.actionCopy}>
        <Text style={[styles.actionTitle, { color: colors.foreground }]}>{title}</Text>
        {detail ? <Text style={[styles.actionDetail, { color: colors.muted }]}>{detail}</Text> : null}
      </View>
      <Text style={[styles.actionChevron, { color: colors.muted }]}>›</Text>
    </Pressable>
  );
}

/** Consistent empty state: soft glyph medallion, title, body, optional action. */
export function EmptyState({ glyph, title, body, action }: { glyph: string; title: string; body: string; action?: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyMedallion, { backgroundColor: colors.soft }]}>
        <Text style={[styles.emptyGlyph, { color: colors.primary }]}>{glyph}</Text>
      </View>
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.emptyBody, { color: colors.muted }]}>{body}</Text>
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
}

/** Consistent loading state: spinner plus label. */
export function LoadingState({ label = "Loading…", style }: { label?: string; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <View style={[styles.loading, style]}>
      <ActivityIndicator color={colors.primary} />
      <Text style={[styles.loadingLabel, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  surface: { borderWidth: 1, borderRadius: radius.xl, padding: spacing.lg + 2 },
  avatar: { alignItems: "center", justifyContent: "center", position: "relative" },
  avatarText: { fontWeight: "800", letterSpacing: 0.5 },
  onlineDot: { position: "absolute", right: 0, bottom: 1, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  iconButton: { width: tap.icon, height: tap.icon, borderRadius: tap.icon / 2, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  sectionTitle: { fontSize: 17, lineHeight: 22, fontWeight: "800", letterSpacing: -0.2 },
  sectionAction: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  pill: { alignSelf: "flex-start", borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 7 },
  pillText: { fontSize: 11, lineHeight: 14, fontWeight: "800", letterSpacing: 0.4 },
  primaryButton: {
    minHeight: tap.control,
    borderRadius: radius.btn,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  primaryButtonText: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  textButton: { minHeight: tap.min, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md },
  textButtonText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  sheetBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(36, 23, 29, 0.36)" },
  sheetKeyboard: { justifyContent: "flex-end", maxHeight: "94%" },
  sheet: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: spacing.xl, maxHeight: "100%" },
  sheetHandle: { width: 42, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: spacing.lg + 2 },
  sheetHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: spacing.xl },
  sheetHeaderCopy: { flex: 1, paddingRight: spacing.md },
  sheetEyebrow: { fontSize: 11, lineHeight: 15, letterSpacing: 1.6, fontWeight: "800", marginBottom: 6 },
  sheetTitle: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4 },
  backHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  backHeaderCopy: { flex: 1, marginHorizontal: 10 },
  backEyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 1.6 },
  backTitle: { fontWeight: "800", letterSpacing: -0.5 },
  backSubtitle: { fontSize: 13, lineHeight: 19 },
  moodOption: { borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  moodOptionEmoji: { fontSize: 20, marginBottom: 4 },
  moodOptionText: { fontSize: 11, lineHeight: 14, fontWeight: "700" },
  screenTitleRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: spacing.xl },
  screenTitleCopy: { flex: 1, paddingRight: spacing.md },
  eyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 1.6, marginBottom: spacing.sm },
  screenTitle: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  screenSubtitle: { marginTop: 7, fontSize: 14, lineHeight: 20 },
  input: {
    minHeight: tap.control,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    fontSize: 15,
    lineHeight: 20,
    marginBottom: 10,
  },
  secureWrap: { position: "relative", justifyContent: "center" },
  secureInput: { paddingRight: 52 },
  secureToggle: { position: "absolute", right: 4, top: 4, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  textArea: {
    minHeight: 110,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingTop: 14,
    paddingBottom: 14,
    fontSize: 15,
    lineHeight: 22,
    textAlignVertical: "top",
    marginBottom: 10,
  },
  fieldLabel: { fontSize: 12, lineHeight: 16, fontWeight: "800", marginBottom: spacing.sm, marginTop: 6 },
  formError: { fontSize: 13, lineHeight: 18, marginBottom: spacing.md },
  actionRow: {
    minHeight: 68,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  actionIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  actionIconText: { fontSize: 20, fontWeight: "700" },
  actionCopy: { flex: 1, marginLeft: spacing.md },
  actionTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  actionDetail: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  actionChevron: { fontSize: 24, marginRight: 2 },
  empty: { alignItems: "center", paddingVertical: spacing.xxxl, paddingHorizontal: spacing.xxl },
  emptyMedallion: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  emptyGlyph: { fontSize: 34 },
  emptyTitle: { fontSize: 17, lineHeight: 22, fontWeight: "800", textAlign: "center" },
  emptyBody: { textAlign: "center", fontSize: 14, lineHeight: 20, marginTop: spacing.sm, maxWidth: 300 },
  emptyAction: { marginTop: spacing.lg, width: "100%" },
  loading: { alignItems: "center", justifyContent: "center", paddingVertical: spacing.xxxl, gap: spacing.md },
  loadingLabel: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
});
