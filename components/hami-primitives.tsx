import { Image, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { IconSymbol, type IconSymbolName } from "@/components/ui/icon-symbol";
import { useColors } from "@/hooks/use-colors";

type SurfaceProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function Surface({ children, style }: SurfaceProps) {
  const colors = useColors();
  return <View style={[styles.surface, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>{children}</View>;
}

export function Avatar({ initials, size = 48, online = false, avatarUrl }: { initials: string; size?: number; online?: boolean; avatarUrl?: string }) {
  const colors = useColors();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: "#EED8DC" }]}>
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
      <IconSymbol name={name} size={19} color={tone === "primary" ? "#FFF9F7" : colors.foreground} />
    </Pressable>
  );
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeading}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {action ? <Pressable onPress={onAction} style={({ pressed }) => pressed && styles.pressed}><Text style={[styles.sectionAction, { color: colors.primary }]}>{action}</Text></Pressable> : null}
    </View>
  );
}

export function Pill({ label, color }: { label: string; color?: string }) {
  const colors = useColors();
  return <View style={[styles.pill, { backgroundColor: color ?? "#F5E7E8" }]}><Text style={[styles.pillText, { color: color ? "#FFFFFF" : colors.primary }]}>{label}</Text></View>;
}

export function PrimaryButton({ label, onPress, icon }: { label: string; onPress?: () => void; icon?: IconSymbolName }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.primary }, pressed && styles.pressed]}>
      {icon ? <IconSymbol name={icon} size={18} color="#FFF9F7" /> : null}
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

export function BottomSheet({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <View style={styles.sheetBackdrop}>
      <View style={[styles.sheet, { backgroundColor: colors.background }, style]}>
        <View style={styles.sheetHandle} />
        {children}
      </View>
    </View>
  );
}

export function SheetHeader({ eyebrow, title, onClose, style }: { eyebrow: string; title: string; onClose: () => void; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <View style={[styles.sheetHeaderRow, style]}>
      <View>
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
        <Text style={[styles.backTitle, { color: colors.foreground, fontSize: titleSize, lineHeight: titleSize + 5 }]}>{title}</Text>
        {subtitle ? <Text style={[styles.backSubtitle, { color: colors.muted, marginTop: subtitleMt }]}>{subtitle}</Text> : null}
      </View>
      <View style={{ width: 42 }} />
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
      onPress={onPress}
      style={[styles.moodOption, { backgroundColor: selected ? "#F5E1E5" : colors.surface, borderColor: selected ? colors.primary : colors.border }, style]}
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

export const styles = StyleSheet.create({
  surface: { borderWidth: 1, borderRadius: 24, padding: 18 },
  avatar: { alignItems: "center", justifyContent: "center", position: "relative" },
  avatarText: { fontWeight: "800", letterSpacing: 0.5 },
  onlineDot: { position: "absolute", right: 0, bottom: 1, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  iconButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  sectionTitle: { fontSize: 17, fontWeight: "800", letterSpacing: -0.2 },
  sectionAction: { fontSize: 13, fontWeight: "700" },
  pill: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  pillText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.2 },
  primaryButton: { minHeight: 50, borderRadius: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 20 },
  primaryButtonText: { color: "#FFF9F7", fontSize: 15, fontWeight: "800" },
  sheetBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(36, 23, 29, 0.36)" },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 34 },
  sheetHandle: { width: 42, height: 4, borderRadius: 2, backgroundColor: "#D8C4C7", alignSelf: "center", marginBottom: 18 },
  sheetHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 17 },
  sheetEyebrow: { fontSize: 10, letterSpacing: 1.5, fontWeight: "800", marginBottom: 5 },
  sheetTitle: { fontSize: 25, fontWeight: "800", letterSpacing: -0.5 },
  backHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  backHeaderCopy: { flex: 1, marginHorizontal: 10 },
  backEyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.5 },
  backTitle: { fontWeight: "800" },
  backSubtitle: { fontSize: 13, lineHeight: 19 },
  moodOption: { borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  moodOptionEmoji: { fontSize: 20, marginBottom: 4 },
  moodOptionText: { fontSize: 10, fontWeight: "700" },
  screenTitleRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 18 },
  screenTitleCopy: { flex: 1, paddingRight: 12 },
  eyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 1.8, marginBottom: 8 },
  screenTitle: { fontSize: 32, lineHeight: 38, fontWeight: "800", letterSpacing: -0.8 },
  screenSubtitle: { marginTop: 7, fontSize: 14, lineHeight: 20 },
});
