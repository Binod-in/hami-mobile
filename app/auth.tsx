import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { FormError, HamiInput, IconButton, PrimaryButton, SecureInput, TextButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useAndroidFocusScroll } from "@/hooks/use-android-focus-scroll";
import { useColors } from "@/hooks/use-colors";
import { radius, shadows, spacing, tap } from "@/lib/design-tokens";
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
  const { scrollRef, onScroll, ensureVisible } = useAndroidFocusScroll();
  const nameWrap = useRef<View>(null);
  const emailWrap = useRef<View>(null);
  const passwordWrap = useRef<View>(null);

  const providers = [
    { id: "google" as const, label: "Google login", glyph: "G", color: "#4285F4", configured: configQuery.data?.google ?? false },
    { id: "facebook" as const, label: "Facebook login", glyph: "f", color: "#1877F2", configured: configQuery.data?.facebook ?? false },
    { id: "phone" as const, label: "Phone number login", glyph: "⌕", color: colors.primary, configured: false },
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

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <View>
              <Text style={[styles.brand, { color: colors.foreground }]}>HAMI</Text>
              <Text style={[styles.brandSub, { color: colors.muted }]}>Your people. Your moments. Private.</Text>
            </View>
            <IconButton name="lock.fill" accessibilityLabel="Privacy information" onPress={() => {}} />
          </View>
          <View style={styles.heading}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>{mode === "login" ? "WELCOME BACK" : "CREATE YOUR PRIVATE HOME"}</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>{mode === "login" ? "Come back to what matters." : "Make space for your people."}</Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>{mode === "login" ? "Sign in with your email and password." : "Start with your email and password. Only you two can read what you share."}</Text>
          </View>
          <View style={[styles.modeSwitch, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Pressable onPress={() => { setMode("login"); setError(""); }} style={[styles.modeItem, mode === "login" && { backgroundColor: colors.soft }]}>
              <Text style={[styles.modeText, { color: mode === "login" ? colors.foreground : colors.muted }]}>Log in</Text>
            </Pressable>
            <Pressable onPress={() => { setMode("register"); setError(""); }} style={[styles.modeItem, mode === "register" && { backgroundColor: colors.soft }]}>
              <Text style={[styles.modeText, { color: mode === "register" ? colors.foreground : colors.muted }]}>Create account</Text>
            </Pressable>
          </View>
          <View style={styles.providerStack}>
            {providers.map((provider) => (
              <Pressable
                key={provider.id}
                onPress={() => continueWithProvider(provider)}
                style={({ pressed }) => [styles.providerButton, shadows.card, { borderColor: colors.border, backgroundColor: colors.surface }, pressed && styles.pressed]}
              >
                <Text style={[styles.providerGlyph, { color: provider.color }]}>{provider.glyph}</Text>
                <View>
                  <Text style={[styles.providerText, { color: colors.foreground }]}>{provider.label}</Text>
                  <Text style={[styles.comingSoon, { color: colors.muted }]}>{provider.configured ? "Continue" : provider.id === "phone" ? "Coming soon" : "Not configured"}</Text>
                </View>
              </Pressable>
            ))}
          </View>
          <View style={styles.orRow}>
            <View style={[styles.orLine, { backgroundColor: colors.border }]} />
            <Text style={[styles.orText, { color: colors.muted }]}>use your HAMI account</Text>
            <View style={[styles.orLine, { backgroundColor: colors.border }]} />
          </View>
          {mode === "register" ? <View ref={nameWrap} collapsable={false}><HamiInput value={name} onChangeText={setName} placeholder="Your name (optional)" onFocus={() => ensureVisible(nameWrap)} /></View> : null}
          <View ref={emailWrap} collapsable={false}>
            <HamiInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Email address" onFocus={() => ensureVisible(emailWrap)} />
          </View>
          <View ref={passwordWrap} collapsable={false}>
            <SecureInput
              value={password}
              onChangeText={setPassword}
              onFocus={() => ensureVisible(passwordWrap)}
              placeholder={mode === "register" ? "Create a password (10+ characters)" : "Password"}
              onSubmitEditing={submit}
              returnKeyType="done"
            />
            <View style={styles.forgotWrap}>
              <TextButton label="Forgot password?" tone="primary" onPress={() => router.push("/forgot-password")} />
            </View>
          </View>
          <FormError message={error} />
          {providerNotice ? <Text style={[styles.notice, { color: colors.primary }]}>{providerNotice}</Text> : null}
          <PrimaryButton label={busy ? "Please wait…" : mode === "login" ? "Log in securely" : "Create my account"} icon="lock.fill" onPress={submit} />
          <Text style={[styles.legal, { color: colors.muted }]}>Your messages are end-to-end encrypted. Only you two can read them — not even HAMI.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingBottom: spacing.xxxl },
  brandRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  brand: { fontSize: 18, lineHeight: 22, fontWeight: "900", letterSpacing: 3 },
  brandSub: { fontSize: 12, lineHeight: 16, marginTop: spacing.xs },
  heading: { marginTop: spacing.xxxl, marginBottom: spacing.xl },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10 },
  modeSwitch: { flexDirection: "row", padding: spacing.xs, borderRadius: radius.md, borderWidth: 1, marginBottom: 15 },
  modeItem: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: tap.min, borderRadius: radius.sm },
  modeText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  providerStack: { gap: 10 },
  providerButton: { minHeight: 60, borderRadius: radius.md, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 10 },
  providerGlyph: { width: 26, fontSize: 18, fontWeight: "900", textAlign: "center", marginRight: 6 },
  providerText: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
  comingSoon: { fontSize: 11, lineHeight: 15, marginTop: 2 },
  orRow: { flexDirection: "row", alignItems: "center", gap: 9, marginVertical: spacing.xl },
  orLine: { height: 1, flex: 1 },
  orText: { fontSize: 11, lineHeight: 15 },
  forgotWrap: { alignSelf: "flex-end", marginTop: -6, marginBottom: 6 },
  notice: { fontSize: 13, lineHeight: 18, marginBottom: spacing.md },
  legal: { textAlign: "center", fontSize: 11, lineHeight: 16, marginTop: 14 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.985 }] },
});
