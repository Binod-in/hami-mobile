import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";

export default function SetupRecoveryScreen() {
  const colors = useColors();
  const router = useRouter();
  const { setupKeys } = useAccount();
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void setupKeys().then(
      (value) => {
        if (!cancelled) setPhrase(value);
      },
      () => {
        if (!cancelled) setError("Could not create your encryption keys. Check your connection and try again.");
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const words = phrase ? phrase.split(" ") : [];

  return <ScreenContainer className="px-6 pt-6" edges={["top", "bottom", "left", "right"]}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}><Text style={[styles.eyebrow, { color: colors.primary }]}>YOUR RECOVERY PHRASE</Text><Text style={[styles.title, { color: colors.foreground }]}>Write these 24 words down.</Text><Text style={[styles.subtitle, { color: colors.muted }]}>They unlock your messages on a new device. HAMI cannot recover them for you — if you lose them, your history is gone forever.</Text>{error ? <Text style={[styles.error, { color: colors.error }]}>{error}</Text> : null}{!phrase && !error ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : null}{words.length > 0 ? <View style={[styles.phraseCard, { backgroundColor: "#2C1B21" }]}>{words.map((word, index) => <View key={`${word}-${index}`} style={styles.word}><Text style={styles.wordIndex}>{index + 1}</Text><Text style={styles.wordText}>{word}</Text></View>)}</View> : null}{words.length > 0 ? <Pressable onPress={() => setAcknowledged((current) => !current)} style={styles.rememberRow}><View style={[styles.checkbox, { borderColor: acknowledged ? colors.primary : colors.border, backgroundColor: acknowledged ? colors.primary : colors.surface }]}>{acknowledged ? <Text style={styles.checkboxMark}>✓</Text> : null}</View><Text style={[styles.rememberText, { color: colors.muted }]}>I wrote my recovery phrase on paper and stored it somewhere safe</Text></Pressable> : null}<PrimaryButton label="Continue" icon="checkmark" onPress={() => acknowledged && router.replace("/")} /><Text style={[styles.note, { color: colors.muted }]}>Never share these words with anyone, including HAMI support. Anyone with them can read your messages.</Text></ScrollView></ScreenContainer>;
}

const styles = StyleSheet.create({
  content: { paddingBottom: 32 },
  eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9, marginTop: 45 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10, marginBottom: 22 },
  error: { fontSize: 12, marginBottom: 12 },
  loader: { marginVertical: 30 },
  phraseCard: { borderRadius: 24, padding: 16, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  word: { width: "31%", flexDirection: "row", alignItems: "center", backgroundColor: "#423027", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 7 },
  wordIndex: { color: "#B9959D", fontSize: 10, fontWeight: "800", marginRight: 6 },
  wordText: { color: "#FFF9F7", fontSize: 12, fontWeight: "700" },
  rememberRow: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 18 },
  checkbox: { width: 22, height: 22, borderRadius: 7, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  checkboxMark: { color: "#FFF9F7", fontSize: 14, fontWeight: "900" },
  rememberText: { fontSize: 12, lineHeight: 17, fontWeight: "700", flex: 1 },
  note: { textAlign: "center", fontSize: 11, lineHeight: 17, marginTop: 13 },
});
