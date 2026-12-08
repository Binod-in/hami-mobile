import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";

import { PrimaryButton, SecureInput, Surface, TextButton } from "@/components/hami-primitives";
import { getStoredEntropy } from "@/lib/_core/auth";
import { useColors } from "@/hooks/use-colors";
import { useNow } from "@/hooks/use-now";
import { entropyToMnemonic } from "@/shared/crypto";
import { plum, radius, spacing } from "@/lib/design-tokens";
import { trpc } from "@/lib/trpc";

const VIEW_SECONDS = 60;

/**
 * "View recovery phrase" flow: re-authenticate (password, or device
 * biometrics where available), then show the SecureStore-kept words for
 * 60 seconds. Works only on the device where setup was done — the server
 * never holds the phrase.
 */
export function RecoveryView() {
  const colors = useColors();
  const now = useNow(1000);
  const verifyMutation = trpc.account.verifyPassword.useMutation();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [biometric, setBiometric] = useState(false);
  const [words, setWords] = useState<string[] | null>(null);
  const [unlockedAt, setUnlockedAt] = useState(0);

  useEffect(() => {
    let live = true;
    if (Platform.OS === "web") return;
    void (async () => {
      try {
        const [hardware, enrolled] = await Promise.all([
          LocalAuthentication.hasHardwareAsync(),
          LocalAuthentication.isEnrolledAsync(),
        ]);
        if (live) setBiometric(hardware && enrolled);
      } catch {
        if (live) setBiometric(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!words) return;
    const timer = setTimeout(() => {
      setWords(null);
      setPassword("");
    }, VIEW_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [words, unlockedAt]);

  const remaining = words ? Math.max(0, VIEW_SECONDS - Math.floor((now.getTime() - unlockedAt) / 1000)) : 0;

  const reveal = async () => {
    const entropyHex = await getStoredEntropy().catch(() => null);
    if (!entropyHex) {
      setError("No recovery phrase on this device. It only exists where setup was done — use your own written copy.");
      return;
    }
    try {
      const phrase = entropyToMnemonic(entropyHex);
      setWords(phrase.split(" "));
      setUnlockedAt(Date.now());
      setPassword("");
      setError("");
    } catch {
      setError("The stored phrase could not be read on this device.");
    }
  };

  const unlockWithPassword = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      await verifyMutation.mutateAsync({ password });
      await reveal();
    } catch {
      setError("Your password is not correct.");
    } finally {
      setBusy(false);
    }
  };

  const unlockWithBiometrics = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: "View your recovery phrase" });
      if (result.success) await reveal();
    } catch {
      setError("Biometric check failed. Try your password instead.");
    } finally {
      setBusy(false);
    }
  };

  if (!words) {
    return (
      <View>
        <Text style={[styles.helper, { color: colors.muted }]}>
          {Platform.OS === "web"
            ? "Recovery phrases aren't stored in browsers. View them in the mobile app on the device where setup was done — the server never holds this phrase, and your password alone cannot restore it."
            : "Viewing works only on the device where setup was done. On a new phone the words must come from your own saved copy — the server never holds this phrase, and your password alone cannot restore it."}
        </Text>
        <SecureInput value={password} onChangeText={(value) => { setPassword(value); setError(""); }} placeholder="Account password" returnKeyType="send" onSubmitEditing={unlockWithPassword} />
        {error ? <Text style={[styles.error, { color: colors.error }]}>{error}</Text> : null}
        <PrimaryButton label={busy ? "Checking…" : "View words"} icon="eye" onPress={unlockWithPassword} />
        {biometric ? (
          <Pressable onPress={unlockWithBiometrics} style={styles.bioButton}>
            <Text style={[styles.bioText, { color: colors.primary }]}>Use biometrics instead</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View>
      <View style={[styles.phraseCard, { backgroundColor: plum.bg }]}>
        {words.map((word, index) => (
          <View key={`${word}-${index}`} style={styles.word}>
            <Text style={styles.wordIndex}>{index + 1}</Text>
            <Text style={styles.wordText}>{word}</Text>
          </View>
        ))}
      </View>
      <Surface style={styles.warningCard}>
        <Text style={[styles.warningTitle, { color: colors.foreground }]}>Keep this off the cloud</Text>
        <Text style={[styles.warningBody, { color: colors.muted }]}>A screenshot goes into cloud photo backups, where someone else could see it. Writing the words on paper is safest.</Text>
      </Surface>
      <Text style={[styles.countdown, { color: colors.muted }]}>Hiding in {remaining} seconds</Text>
      <TextButton label="Hide now" onPress={() => setWords(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  helper: { fontSize: 13, lineHeight: 19, marginBottom: spacing.lg },
  error: { fontSize: 13, lineHeight: 18, marginBottom: spacing.md },
  bioButton: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: spacing.sm },
  bioText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  phraseCard: { borderRadius: radius.xl, padding: spacing.lg, flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  word: { flexGrow: 1, flexBasis: "30%", flexDirection: "row", alignItems: "center", backgroundColor: plum.soft, borderRadius: 10, paddingHorizontal: spacing.sm, paddingVertical: 8 },
  wordIndex: { color: plum.faint, fontSize: 11, fontWeight: "800", marginRight: 6 },
  wordText: { color: plum.text, fontSize: 13, fontWeight: "700" },
  warningCard: { marginTop: spacing.lg, padding: 15 },
  warningTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  warningBody: { fontSize: 13, lineHeight: 19, marginTop: 5 },
  countdown: { textAlign: "center", fontSize: 12, lineHeight: 16, marginTop: spacing.lg },
});
