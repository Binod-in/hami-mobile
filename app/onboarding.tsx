import { useState } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { PrimaryButton } from "@/components/hami-primitives";
import { useColors } from "@/hooks/use-colors";
import { spacing } from "@/lib/design-tokens";

const slides = [
  { eyebrow: "WELCOME TO HAMI", title: "Far apart.\nStill together.", body: "A private digital home for the people who matter most.", glyph: "♥", tint: "#F4DCE1" },
  { eyebrow: "SHARE THE EVERYDAY", title: "The little things\nare everything.", body: "Keep a gentle timeline of moods, meals, places, and tiny moments.", glyph: "✦", tint: "#E8E2F3" },
  { eyebrow: "KEEP IT CLOSE", title: "Memories that\nfeel like home.", body: "Preserve the days you never want to forget, together.", glyph: "◌", tint: "#F4E6D7" },
  { eyebrow: "YOUR PRIVATE SPACE", title: "Stay close to\nwhat matters.", body: "Connect with a partner, family, or the people who make life feel like yours.", glyph: "☾", tint: "#E2ECE5" },
];

export default function OnboardingScreen() {
  const colors = useColors();
  const router = useRouter();
  const { height } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const slide = slides[index];
  const isLast = index === slides.length - 1;
  // Shrink the artwork on short screens so headline + actions never clip.
  const artSize = Math.min(260, Math.max(180, height - 520));

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <View style={styles.topBar}>
        <Text style={[styles.brand, { color: colors.foreground }]}>HAMI</Text>
        {!isLast ? <Pressable onPress={() => router.replace("/")} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}><Text style={[styles.skip, { color: colors.muted }]}>Skip</Text></Pressable> : null}
      </View>
      <View style={styles.content}>
        <View style={[styles.art, { backgroundColor: slide.tint, width: artSize, height: artSize, borderRadius: artSize / 2 }]}>
          <View style={[styles.artOrbit, { width: artSize * 0.75, height: artSize * 0.75, borderRadius: artSize * 0.375 }]} />
          <Text style={[styles.glyph, { color: colors.primary, fontSize: artSize * 0.35 }]}>{slide.glyph}</Text>
          <View style={[styles.artDot, { backgroundColor: colors.primary }]} />
        </View>
        <Text style={[styles.eyebrow, { color: colors.primary }]}>{slide.eyebrow}</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>{slide.title}</Text>
        <Text style={[styles.body, { color: colors.muted }]}>{slide.body}</Text>
      </View>
      <View>
        <View style={styles.dots}>
          {slides.map((item, dotIndex) => (
            <View key={item.eyebrow} style={[styles.dot, { backgroundColor: dotIndex === index ? colors.primary : colors.border, width: dotIndex === index ? 26 : 7 }]} />
          ))}
        </View>
        <PrimaryButton label={isLast ? "Enter your shared home" : "Continue"} icon={isLast ? "heart.fill" : "arrow.up.right"} onPress={() => isLast ? router.replace("/") : setIndex((value) => value + 1)} />
        <Pressable onPress={() => router.replace("/")} style={styles.login}>
          <Text style={[styles.loginText, { color: colors.muted }]}>Already have an account? <Text style={{ color: colors.primary, fontWeight: "800" }}>Log in</Text></Text>
        </Pressable>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 44 },
  brand: { fontSize: 17, lineHeight: 22, fontWeight: "900", letterSpacing: 3 },
  skip: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  content: { flex: 1, justifyContent: "center", alignItems: "center", paddingBottom: spacing.xl },
  art: { alignItems: "center", justifyContent: "center", position: "relative", marginBottom: spacing.xxxl },
  artOrbit: { position: "absolute", borderWidth: 1, borderColor: "rgba(148, 88, 105, 0.28)", transform: [{ rotate: "28deg" }] },
  glyph: { fontWeight: "800" },
  artDot: { width: 10, height: 10, borderRadius: 5, position: "absolute", right: "22%", bottom: "24%" },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 2, marginBottom: spacing.md },
  title: { textAlign: "center", fontSize: 34, lineHeight: 40, letterSpacing: -1, fontWeight: "800" },
  body: { textAlign: "center", fontSize: 15, lineHeight: 22, maxWidth: 300, marginTop: 14 },
  dots: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: spacing.lg },
  dot: { height: 7, borderRadius: 4 },
  login: { alignItems: "center", justifyContent: "center", minHeight: 44, marginTop: spacing.sm },
  loginText: { fontSize: 13, lineHeight: 18 },
});
