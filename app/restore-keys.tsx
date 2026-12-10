import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { FormError, HamiTextArea, PrimaryButton, TextButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useAndroidFocusScroll } from "@/hooks/use-android-focus-scroll";
import { useColors } from "@/hooks/use-colors";
import { spacing } from "@/lib/design-tokens";

export default function RestoreKeysScreen() {
  const colors = useColors();
  const router = useRouter();
  const { restoreKeys, skipUnlock } = useAccount();
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { scrollRef, onScroll, ensureVisible } = useAndroidFocusScroll();
  const phraseWrap = useRef<View>(null);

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

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.eyebrow, { color: colors.primary }]}>UNLOCK YOUR HISTORY</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>Enter your recovery phrase.</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>This device does not hold your encryption keys yet. Your messages stay locked until you restore them — a password alone cannot unlock them.</Text>
          <View ref={phraseWrap} collapsable={false}>
            <HamiTextArea
              value={phrase}
              onChangeText={(value) => { setPhrase(value); setError(""); }}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="your 12 recovery words…"
              onFocus={() => ensureVisible(phraseWrap)}
              style={styles.phraseInput}
            />
          </View>
          <FormError message={error} />
          <PrimaryButton label={busy ? "Unlocking…" : "Restore my history"} icon="lock.fill" onPress={submit} />
          <TextButton label="Skip for now" onPress={skip} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingTop: spacing.xxxl, paddingBottom: 30 },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10, marginBottom: spacing.xl },
  phraseInput: { minHeight: 132 },
});
