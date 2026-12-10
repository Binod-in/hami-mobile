import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { FieldLabel, FormError, HamiInput, IconButton, PrimaryButton, SecureInput, TextButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useAndroidFocusScroll } from "@/hooks/use-android-focus-scroll";
import { useColors } from "@/hooks/use-colors";
import { spacing } from "@/lib/design-tokens";

export default function ForgotPasswordScreen() {
  const colors = useColors();
  const router = useRouter();
  const { requestPasswordReset, confirmPasswordReset } = useAccount();
  const [step, setStep] = useState<"request" | "confirm">("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { scrollRef, onScroll, ensureVisible } = useAndroidFocusScroll();
  const emailWrap = useRef<View>(null);
  const codeWrap = useRef<View>(null);
  const passwordWrap = useRef<View>(null);

  const request = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await requestPasswordReset(email.trim().toLowerCase());
      setStep("confirm");
    } catch {
      setError("Could not send a code. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!/^\d{6}$/.test(code.trim()) || newPassword.length < 10) {
      setError("Enter the 6-digit code and a new password with at least 10 characters.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await confirmPasswordReset(email.trim().toLowerCase(), code.trim(), newPassword);
      if (!result.ok) {
        setError(result.error ?? "Reset failed.");
        return;
      }
      router.replace("/auth");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <IconButton name="chevron.left" accessibilityLabel="Go back" onPress={() => router.back()} />
          <View style={styles.heading}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>ACCOUNT RECOVERY</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Forgot your password?</Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>{step === "request" ? "Enter the email linked to your HAMI account and we’ll send a reset code." : "Enter the code from your email and choose a new password."}</Text>
          </View>
          {step === "request" ? (
            <View>
              <FieldLabel>Email address</FieldLabel>
              <View ref={emailWrap} collapsable={false}>
                <HamiInput
                  value={email}
                  onChangeText={(value) => { setEmail(value); setError(""); }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="you@example.com"
                  returnKeyType="send"
                  onSubmitEditing={request}
                  onFocus={() => ensureVisible(emailWrap)}
                />
              </View>
              <FormError message={error} />
              <PrimaryButton label={busy ? "Sending…" : "Send reset code"} icon="paperplane.fill" onPress={request} />
            </View>
          ) : (
            <View>
              <FieldLabel>Reset code</FieldLabel>
              <View ref={codeWrap} collapsable={false}>
                <HamiInput
                  value={code}
                  onChangeText={(value) => { setCode(value); setError(""); }}
                  keyboardType="number-pad"
                  maxLength={6}
                  placeholder="123456"
                  style={styles.codeInput}
                  onFocus={() => ensureVisible(codeWrap)}
                />
              </View>
              <FieldLabel>New password</FieldLabel>
              <View ref={passwordWrap} collapsable={false}>
                <SecureInput
                  value={newPassword}
                  onChangeText={(value) => { setNewPassword(value); setError(""); }}
                  placeholder="10+ characters"
                  returnKeyType="send"
                  onSubmitEditing={confirm}
                  onFocus={() => ensureVisible(passwordWrap)}
                />
              </View>
              <FormError message={error} />
              <PrimaryButton label={busy ? "Resetting…" : "Set new password"} icon="lock.fill" onPress={confirm} />
            </View>
          )}
          <Text style={[styles.warning, { color: colors.warning }]}>Resetting your password does not restore your message history. You still need your recovery phrase for that.</Text>
          <TextButton label="Back to login" onPress={() => router.replace("/auth")} />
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
  codeInput: { letterSpacing: 4 },
  warning: { fontSize: 12, lineHeight: 17, marginTop: spacing.lg },
});
