import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { IconButton, PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";

export default function AuthScreen() {
  const colors = useColors();
  const router = useRouter();
  const { register, signIn } = useAccount();
  const configQuery = trpc.auth.config.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [providerNotice, setProviderNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const providers = [
    { id: "google" as const, label: "Google login", glyph: "G", color: "#4285F4", configured: configQuery.data?.google ?? false },
    { id: "facebook" as const, label: "Facebook login", glyph: "f", color: "#1877F2", configured: configQuery.data?.facebook ?? false },
    { id: "phone" as const, label: "Phone number login", glyph: "⌕", color: "#B94A63", configured: false },
  ];

  const continueWithProvider = (provider: (typeof providers)[number]) => {
    if (!provider.configured) {
      setProviderNotice(`${provider.label} is not configured yet. For now, use your email and password.`);
      return;
    }
    setProviderNotice(`${provider.label} will open in your browser in the next update.`);
  };

  const submit = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail) || (mode === "register" ? password.length < 10 : password.length < 1)) {
      setError(mode === "register" ? "Enter a valid email and a password with at least 10 characters." : "Enter your email and password.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = mode === "login" ? await signIn(cleanEmail, password) : await register(cleanEmail, password, name.trim() || undefined);
      if (!result.ok) {
        setError(result.error ?? "Something went wrong. Please try again.");
        return;
      }
      router.replace("/");
    } finally {
      setBusy(false);
    }
  };

  return <ScreenContainer className="px-6 pt-5" edges={["top", "bottom", "left", "right"]}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}><View style={styles.brandRow}><View><Text style={[styles.brand, { color: colors.foreground }]}>HAMI</Text><Text style={[styles.brandSub, { color: colors.muted }]}>Your people. Your moments. Private.</Text></View><IconButton name="lock.fill" accessibilityLabel="Privacy information" onPress={() => {}} /></View><View style={styles.heading}><Text style={[styles.eyebrow, { color: colors.primary }]}>{mode === "login" ? "WELCOME BACK" : "CREATE YOUR PRIVATE HOME"}</Text><Text style={[styles.title, { color: colors.foreground }]}>{mode === "login" ? "Come back to what matters." : "Make space for your people."}</Text><Text style={[styles.subtitle, { color: colors.muted }]}>{mode === "login" ? "Sign in with your email and password." : "Start with your email and password. Only you two can read what you share."}</Text></View><View style={[styles.modeSwitch, { backgroundColor: colors.surface, borderColor: colors.border }]}><Pressable onPress={() => { setMode("login"); setError(""); }} style={[styles.modeItem, mode === "login" && { backgroundColor: "#F4E1E4" }]}><Text style={[styles.modeText, { color: mode === "login" ? colors.primary : colors.muted }]}>Log in</Text></Pressable><Pressable onPress={() => { setMode("register"); setError(""); }} style={[styles.modeItem, mode === "register" && { backgroundColor: "#F4E1E4" }]}><Text style={[styles.modeText, { color: mode === "register" ? colors.primary : colors.muted }]}>Create account</Text></Pressable></View><View style={styles.providerStack}>{providers.map((provider) => <Pressable key={provider.id} onPress={() => continueWithProvider(provider)} style={({ pressed }) => [styles.providerButton, { borderColor: colors.border, backgroundColor: colors.surface }, pressed && styles.pressed]}><Text style={[styles.providerGlyph, { color: provider.color }]}>{provider.glyph}</Text><View><Text style={[styles.providerText, { color: colors.foreground }]}>{provider.label}</Text><Text style={[styles.comingSoon, { color: colors.muted }]}>{provider.configured ? "Continue" : provider.id === "phone" ? "Coming soon" : "Not configured"}</Text></View></Pressable>)}</View><View style={styles.orRow}><View style={[styles.orLine, { backgroundColor: colors.border }]} /><Text style={[styles.orText, { color: colors.muted }]}>use your HAMI account</Text><View style={[styles.orLine, { backgroundColor: colors.border }]} /></View>{mode === "register" ? <TextInput value={name} onChangeText={setName} placeholder="Your name (optional)" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.surface }]} /> : null}<TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Email address" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.surface }]} /><View><TextInput value={password} onChangeText={setPassword} secureTextEntry placeholder={mode === "register" ? "Create a password (10+ characters)" : "Password"} placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.surface }]} onSubmitEditing={submit} returnKeyType="done" /><Pressable onPress={() => router.push("/forgot-password")} style={styles.forgot}><Text style={[styles.forgotText, { color: colors.primary }]}>Forgot password?</Text></Pressable></View>{error ? <Text style={[styles.error, { color: colors.error }]}>{error}</Text> : null}{providerNotice ? <Text style={[styles.notice, { color: colors.primary }]}>{providerNotice}</Text> : null}<PrimaryButton label={busy ? "Please wait…" : mode === "login" ? "Log in securely" : "Create my account"} icon="lock.fill" onPress={submit} /><Text style={[styles.legal, { color: colors.muted }]}>Your messages are end-to-end encrypted. Only you two can read them — not even HAMI.</Text></ScrollView></KeyboardAvoidingView></ScreenContainer>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, content: { paddingBottom: 32 }, brandRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }, brand: { fontSize: 18, fontWeight: "900", letterSpacing: 3 }, brandSub: { fontSize: 11, marginTop: 4 }, heading: { marginTop: 43, marginBottom: 22 }, eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 }, title: { fontSize: 31, lineHeight: 36, fontWeight: "800", letterSpacing: -0.7 }, subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10 }, modeSwitch: { flexDirection: "row", padding: 4, borderRadius: 16, borderWidth: 1, marginBottom: 15 }, modeItem: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 12 }, modeText: { fontSize: 12, fontWeight: "800" }, providerStack: { gap: 9 }, providerButton: { minHeight: 55, borderRadius: 16, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" }, providerGlyph: { width: 24, fontSize: 18, fontWeight: "900", textAlign: "center", marginRight: 6 }, providerText: { fontSize: 13, fontWeight: "700" }, comingSoon: { fontSize: 10, marginTop: 2 }, orRow: { flexDirection: "row", alignItems: "center", gap: 9, marginVertical: 19 }, orLine: { height: 1, flex: 1 }, orText: { fontSize: 10 }, input: { minHeight: 49, borderRadius: 15, borderWidth: 1, paddingHorizontal: 14, fontSize: 14, marginBottom: 10 }, forgot: { alignSelf: "flex-end", marginTop: -2, marginBottom: 14 }, forgotText: { fontSize: 11, fontWeight: "800" }, error: { fontSize: 12, lineHeight: 17, marginBottom: 12 }, notice: { fontSize: 12, lineHeight: 17, marginBottom: 12 }, legal: { textAlign: "center", fontSize: 10, lineHeight: 15, marginTop: 14 }, pressed: { opacity: 0.7, transform: [{ scale: 0.985 }] },
});
