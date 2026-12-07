import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { IconButton, PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";

export default function VerifyEmailScreen() {
  const colors = useColors();
  const router = useRouter();
  const { profile, verifyEmail, resendVerification } = useAccount();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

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

  return <ScreenContainer className="px-6 pt-5" edges={["top", "bottom", "left", "right"]}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView contentContainerStyle={styles.content}><IconButton name="chevron.left" accessibilityLabel="Go back" onPress={() => router.back()} /><View style={styles.heading}><Text style={[styles.eyebrow, { color: colors.primary }]}>VERIFY YOUR EMAIL</Text><Text style={[styles.title, { color: colors.foreground }]}>Check your inbox.</Text><Text style={[styles.subtitle, { color: colors.muted }]}>We sent a 6-digit code to {profile?.email || "your email"}. You need it before you can connect with your partner.</Text></View><Text style={[styles.label, { color: colors.muted }]}>Verification code</Text><TextInput value={code} onChangeText={(value) => { setCode(value); setError(""); }} keyboardType="number-pad" maxLength={6} placeholder="123456" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} returnKeyType="send" onSubmitEditing={submit} />{error ? <Text style={[styles.error, { color: colors.error }]}>{error}</Text> : null}{notice ? <Text style={[styles.notice, { color: colors.primary }]}>{notice}</Text> : null}<PrimaryButton label={busy ? "Verifying…" : "Verify email"} icon="checkmark" onPress={submit} /><Pressable onPress={resend} style={styles.cancel}><Text style={[styles.cancelText, { color: colors.muted }]}>Resend code</Text></Pressable></ScrollView></KeyboardAvoidingView></ScreenContainer>;
}

const styles = StyleSheet.create({ flex: { flex: 1 }, content: { paddingTop: 4, paddingBottom: 30 }, heading: { marginTop: 42, marginBottom: 28 }, eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 }, title: { fontSize: 31, lineHeight: 37, fontWeight: "800", letterSpacing: -0.7 }, subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10 }, label: { fontSize: 11, fontWeight: "800", marginBottom: 7 }, input: { minHeight: 50, borderRadius: 15, borderWidth: 1, paddingHorizontal: 14, fontSize: 18, letterSpacing: 4, marginBottom: 10 }, error: { fontSize: 12, marginBottom: 12 }, notice: { fontSize: 12, marginBottom: 12 }, cancel: { alignItems: "center", paddingVertical: 15 }, cancelText: { fontSize: 13, fontWeight: "700" },
});
