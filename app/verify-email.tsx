import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { FieldLabel, FormError, HamiInput, IconButton, PrimaryButton, TextButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useAndroidFocusScroll } from "@/hooks/use-android-focus-scroll";
import { useColors } from "@/hooks/use-colors";
import { spacing } from "@/lib/design-tokens";

export default function VerifyEmailScreen() {
  const colors = useColors();
  const router = useRouter();
  const { profile, verifyEmail, resendVerification } = useAccount();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const { scrollRef, onScroll, ensureVisible } = useAndroidFocusScroll();
  const codeWrap = useRef<View>(null);

  const submit = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await verifyEmail(code.trim());
      if (!result.ok) {
        setError(result.error ?? "Verification failed.");
        return;
      }
      router.replace("/");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError("");
    const result = await resendVerification();
    if (!result.ok) {
      setError(result.error ?? "Could not resend the code.");
      return;
    }
    setNotice(result.sent ? "A new code is on its way." : "Email delivery is not configured yet. Ask for a code later.");
  };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <IconButton name="chevron.left" accessibilityLabel="Go back" onPress={() => router.back()} />
          <View style={styles.heading}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>VERIFY YOUR EMAIL</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Check your inbox.</Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>We sent a 6-digit code to {profile?.email || "your email"}. You need it before you can connect with your partner.</Text>
          </View>
          <FieldLabel>Verification code</FieldLabel>
          <View ref={codeWrap} collapsable={false}>
            <HamiInput
              value={code}
              onChangeText={(value) => { setCode(value); setError(""); }}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="123456"
              returnKeyType="send"
              onSubmitEditing={submit}
              onFocus={() => ensureVisible(codeWrap)}
              style={styles.codeInput}
            />
          </View>
          <FormError message={error} />
          {notice ? <Text style={[styles.notice, { color: colors.primary }]}>{notice}</Text> : null}
          <PrimaryButton label={busy ? "Verifying…" : "Verify email"} icon="checkmark" onPress={submit} />
          <TextButton label="Resend code" onPress={resend} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingTop: spacing.xs, paddingBottom: 30 },
  heading: { marginTop: spacing.xxxl, marginBottom: spacing.xxl },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10 },
  codeInput: { fontSize: 18, letterSpacing: 4 },
  notice: { fontSize: 13, lineHeight: 18, marginBottom: spacing.md },
});
