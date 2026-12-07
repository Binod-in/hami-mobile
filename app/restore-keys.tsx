import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";

export default function RestoreKeysScreen() {
  const colors = useColors();
  const router = useRouter();
  const { restoreKeys, skipUnlock } = useAccount();
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (phrase.trim().split(/\s+/).length < 12) {
      setError("Enter your full recovery phrase.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await restoreKeys(phrase);
      if (!result.ok) {
        setError(result.error ?? "That recovery phrase is not valid.");
        return;
      }
      router.replace("/");
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    skipUnlock();
    router.replace("/");
  };

  return <ScreenContainer className="px-6 pt-6" edges={["top", "bottom", "left", "right"]}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView contentContainerStyle={styles.content}><Text style={[styles.eyebrow, { color: colors.primary }]}>UNLOCK YOUR HISTORY</Text><Text style={[styles.title, { color: colors.foreground }]}>Enter your recovery phrase.</Text><Text style={[styles.subtitle, { color: colors.muted }]}>This device does not hold your encryption keys yet. Your messages stay locked until you restore them — a password alone cannot unlock them.</Text><TextInput value={phrase} onChangeText={(value) => { setPhrase(value); setError(""); }} autoCapitalize="none" autoCorrect={false} multiline placeholder="your 24 recovery words…" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} />{error ? <Text style={[styles.error, { color: colors.error }]}>{error}</Text> : null}<PrimaryButton label={busy ? "Unlocking…" : "Restore my history"} icon="lock.fill" onPress={submit} /><Pressable onPress={skip} style={styles.cancel}><Text style={[styles.cancelText, { color: colors.muted }]}>Skip for now</Text></Pressable></ScrollView></KeyboardAvoidingView></ScreenContainer>;
}

const styles = StyleSheet.create({ flex: { flex: 1 }, content: { paddingTop: 45, paddingBottom: 30 }, eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 }, title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 }, subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10, marginBottom: 22 }, input: { minHeight: 120, borderRadius: 15, borderWidth: 1, paddingHorizontal: 14, paddingTop: 14, fontSize: 14, textAlignVertical: "top", marginBottom: 10 }, error: { fontSize: 12, marginBottom: 12 }, cancel: { alignItems: "center", paddingVertical: 15 }, cancelText: { fontSize: 13, fontWeight: "700" },
});
