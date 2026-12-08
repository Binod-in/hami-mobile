import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { FieldLabel, FormError, HamiInput, LoadingState, PrimaryButton, Surface } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";
import { findConfirmationMismatches, pickConfirmationIndexes } from "@/lib/recovery-confirm";
import { plum, radius, spacing, tap } from "@/lib/design-tokens";

export default function SetupRecoveryScreen() {
  const colors = useColors();
  const router = useRouter();
  const { setupKeys } = useAccount();
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [answers, setAnswers] = useState<string[]>(["", "", ""]);

  useEffect(() => {
    let cancelled = false;
    void setupKeys().then(
      (value) => {
        if (!cancelled) setPhrase(value);
      },
      (reason) => {
        if (!cancelled) {
          if (__DEV__) console.error("[setup-recovery] key provisioning failed:", reason instanceof Error ? (reason.stack ?? reason.message) : String(reason));
          setError("Could not create your encryption keys. Check your connection and try again.");
        }
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const words = phrase ? phrase.split(" ") : [];
  const picks = useMemo(() => (words.length >= 12 ? pickConfirmationIndexes(words.length, 3) : []), [words.length]);

  const setAnswer = (slot: number, value: string) => {
    setAnswers((current) => current.map((existing, index) => (index === slot ? value : existing)));
    setConfirmError("");
  };

  const finish = () => {
    if (!acknowledged) return;
    const mismatches = findConfirmationMismatches(words, picks.map((index, slot) => ({ index, value: answers[slot] ?? "" })));
    if (mismatches.length > 0) {
      const numbers = mismatches.map((index) => `#${index + 1}`).join(", ");
      setConfirmError(`Word ${numbers} ${mismatches.length === 1 ? "doesn't" : "don't"} match — check your written copy and try again.`);
      return;
    }
    router.replace("/");
  };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.eyebrow, { color: colors.primary }]}>YOUR RECOVERY PHRASE</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>Write these 12 words down.</Text>
        <Text style={[styles.subtitle, { color: colors.muted }]}>They unlock your messages on a new device. HAMI cannot recover them for you — if you lose them, your history is gone forever.</Text>
        <FormError message={error} />
        {!phrase && !error ? <LoadingState label="Creating your encryption keys…" /> : null}
        {words.length > 0 ? (
          <View style={[styles.phraseCard, { backgroundColor: plum.bg }]}>
            {words.map((word, index) => (
              <View key={`${word}-${index}`} style={styles.word}>
                <Text style={styles.wordIndex}>{index + 1}</Text>
                <Text style={styles.wordText}>{word}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {words.length > 0 ? (
          <Surface style={styles.warningCard}>
            <Text style={[styles.warningTitle, { color: colors.foreground }]}>Keep this off the cloud</Text>
            <Text style={[styles.warningBody, { color: colors.muted }]}>A screenshot goes into cloud photo backups, where someone else could see it. Writing the words on paper is safest.</Text>
          </Surface>
        ) : null}
        {words.length > 0 ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: acknowledged }}
            onPress={() => setAcknowledged((current) => !current)}
            style={styles.rememberRow}
          >
            <View style={[styles.checkbox, { borderColor: acknowledged ? colors.primary : colors.border, backgroundColor: acknowledged ? colors.primary : colors.surface }]}>
              {acknowledged ? <Text style={[styles.checkboxMark, { color: colors.onPrimary }]}>✓</Text> : null}
            </View>
            <Text style={[styles.rememberText, { color: colors.muted }]}>I wrote my recovery phrase on paper and stored it somewhere safe</Text>
          </Pressable>
        ) : null}
        {words.length > 0 && acknowledged ? (
          <View style={styles.confirmBlock}>
            <Text style={[styles.confirmTitle, { color: colors.foreground }]}>Prove you wrote it down</Text>
            <Text style={[styles.confirmBody, { color: colors.muted }]}>Type 3 words from your phrase to finish setup.</Text>
            {picks.map((index, slot) => (
              <View key={index}>
                <FieldLabel>{`Word #${index + 1}`}</FieldLabel>
                <HamiInput
                  value={answers[slot] ?? ""}
                  onChangeText={(value) => setAnswer(slot, value)}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={`Word #${index + 1}`}
                />
              </View>
            ))}
            <FormError message={confirmError} />
          </View>
        ) : null}
        {words.length > 0 ? <PrimaryButton label="Continue" icon="checkmark" disabled={!acknowledged} onPress={finish} /> : null}
        <Text style={[styles.note, { color: colors.muted }]}>Never share these words with anyone, including HAMI support. Anyone with them can read your messages.</Text>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxxl },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9, marginTop: spacing.xxxl },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10, marginBottom: spacing.xl },
  phraseCard: { borderRadius: radius.xl, padding: spacing.lg, flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  word: { flexGrow: 1, flexBasis: "30%", flexDirection: "row", alignItems: "center", backgroundColor: plum.soft, borderRadius: 10, paddingHorizontal: spacing.sm, paddingVertical: 8 },
  wordIndex: { color: plum.faint, fontSize: 11, fontWeight: "800", marginRight: 6 },
  wordText: { color: plum.text, fontSize: 13, fontWeight: "700" },
  warningCard: { marginTop: spacing.lg, padding: 15 },
  warningTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  warningBody: { fontSize: 13, lineHeight: 19, marginTop: 5 },
  rememberRow: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: spacing.lg, minHeight: tap.min },
  checkbox: { width: 24, height: 24, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  checkboxMark: { fontSize: 14, fontWeight: "900" },
  rememberText: { fontSize: 13, lineHeight: 18, fontWeight: "600", flex: 1 },
  confirmBlock: { marginBottom: spacing.lg },
  confirmTitle: { fontSize: 17, lineHeight: 22, fontWeight: "800" },
  confirmBody: { fontSize: 13, lineHeight: 19, marginTop: 5, marginBottom: spacing.md },
  note: { textAlign: "center", fontSize: 12, lineHeight: 17, marginTop: 13 },
});
