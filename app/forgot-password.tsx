import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { IconButton, PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";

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

  return <ScreenContainer className="px-6 pt-5" edges={["top", "bottom", "left", "right"]}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView contentContainerStyle={styles.content}><IconButton name="chevron.left" accessibilityLabel="Go back" onPress={() => router.back()} /><View style={styles.heading}><Text style={[styles.eyebrow, { color: colors.primary }]}>ACCOUNT RECOVERY</Text><Text style={[styles.title, { color: colors.foreground }]}>Forgot your password?</Text><Text style={[styles.subtitle, { color: colors.muted }]}>{step === "request" ? "Enter the email linked to your HAMI account and we’ll send a reset code." : "Enter the code from your email and choose a new password."}</Text></View>{step === "request" ? <View><Text style={[styles.label, { color: colors.muted }]}>Email address</Text><TextInput value={email} onChangeText={(value) => { setEmail(value); setError(""); }} keyboardType="email-address" autoCapitalize="none" placeholder="you@example.com" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} returnKeyType="send" onSubmitEditing={request} />{error ? <Text style={[styles.error, { color: colors.error }]}>{error}</Text> : null}<PrimaryButton label={busy ? "Sending…" : "Send reset code"} icon="paperplane.fill" onPress={request} /></View> : <View><Text style={[styles.label, { color: colors.muted }]}>Reset code</Text><TextInput value={code} onChangeText={(value) => { setCode(value); setError(""); }} keyboardType="number-pad" maxLength={6} placeholder="123456" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} /><Text style={[styles.label, { color: colors.muted }]}>New password</Text><TextInput value={newPassword} onChangeText={(value) => { setNewPassword(value); setError(""); }} secureTextEntry placeholder="10+ characters" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} returnKeyType="send" onSubmitEditing={confirm} />{error ? <Text style={[styles.error, { color: colors.error }]}>{error}</Text> : null}<PrimaryButton label={busy ? "Resetting…" : "Set new password"} icon="lock.fill" onPress={confirm} /></View>}<Text style={[styles.warning, { color: colors.warning }]}>Resetting your password does not restore your message history. You still need your recovery phrase for that.</Text><Pressable onPress={() => router.replace("/auth")} style={styles.cancel}><Text style={[styles.cancelText, { color: colors.muted }]}>Back to login</Text></Pressable></ScrollView></KeyboardAvoidingView></ScreenContainer>;
}

const styles = StyleSheet.create({ flex: { flex: 1 }, content: { paddingTop: 4, paddingBottom: 30 }, heading: { marginTop: 42, marginBottom: 28 }, eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 }, title: { fontSize: 31, lineHeight: 37, fontWeight: "800", letterSpacing: -0.7 }, subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10 }, label: { fontSize: 11, fontWeight: "800", marginBottom: 7 }, input: { minHeight: 50, borderRadius: 15, borderWidth: 1, paddingHorizontal: 14, fontSize: 14, marginBottom: 10 }, error: { fontSize: 12, marginBottom: 12 }, warning: { fontSize: 11, lineHeight: 16, marginTop: 16 }, cancel: { alignItems: "center", paddingVertical: 15 }, cancelText: { fontSize: 13, fontWeight: "700" },
});
