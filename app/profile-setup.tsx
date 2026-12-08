import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { FieldLabel, FormError, HamiInput, PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { initialsFor } from "@/lib/utils";
import { useColors } from "@/hooks/use-colors";
import { radius, spacing, tap } from "@/lib/design-tokens";

const modes = ["Partner", "Family", "Friends", "Private group"] as const;

export default function ProfileSetupScreen() {
  const colors = useColors();
  const router = useRouter();
  const account = useAccount();
  const [displayName, setDisplayName] = useState(account.profile?.displayName ?? "");
  const [username, setUsername] = useState(account.profile?.username ?? "");
  const [mode, setMode] = useState<(typeof modes)[number]>("Partner");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const finish = async () => {
    const cleanName = displayName.trim();
    const cleanUsername = username.trim().replace(/^@/, "").toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!cleanName || cleanUsername.length < 2) {
      setError("Add your display name and a username (letters, numbers, underscore) to continue.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await account.updateProfile({ displayName: cleanName, username: cleanUsername, connectionMode: mode });
      router.replace("/(tabs)");
    } catch {
      setError("That username may be taken. Try another one.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.brand, { color: colors.foreground }]}>HAMI</Text>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>MAKE IT YOURS</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>A few details before you begin.</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>Your profile stays private. You can change these details any time.</Text>
          <View style={[styles.avatar, { backgroundColor: colors.soft }]}>
            <Text style={[styles.avatarText, { color: colors.primary }]}>{initialsFor(displayName.trim(), "YOU")}</Text>
          </View>
          <FieldLabel>Display name</FieldLabel>
          <HamiInput value={displayName} onChangeText={setDisplayName} placeholder="What should people call you?" />
          <FieldLabel>Username</FieldLabel>
          <HamiInput value={username} onChangeText={setUsername} autoCapitalize="none" placeholder="yourname" />
          <FieldLabel>Who are you connecting with?</FieldLabel>
          <View style={styles.modeGrid}>
            {modes.map((item) => (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === item }}
                onPress={() => setMode(item)}
                style={[styles.mode, { backgroundColor: mode === item ? colors.soft : colors.surface, borderColor: mode === item ? colors.primary : colors.border }]}
              >
                <Text style={[styles.modeText, { color: mode === item ? colors.foreground : colors.muted }]}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <FormError message={error} />
          <PrimaryButton label={busy ? "Saving…" : "Create my private home"} icon="heart.fill" onPress={finish} />
          <Text style={[styles.note, { color: colors.muted }]}>You can invite your partner later using your private invite code.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingBottom: spacing.xxxl },
  brand: { fontSize: 18, lineHeight: 22, fontWeight: "900", letterSpacing: 3, marginBottom: spacing.xxxl },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 9 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 10, marginBottom: spacing.xl },
  avatar: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", alignSelf: "center", marginBottom: spacing.xl },
  avatarText: { fontSize: 17, fontWeight: "900", letterSpacing: 0.5 },
  modeGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.lg },
  mode: { borderRadius: radius.full, borderWidth: 1, paddingHorizontal: spacing.lg, minHeight: tap.min, alignItems: "center", justifyContent: "center" },
  modeText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  note: { textAlign: "center", fontSize: 12, lineHeight: 17, marginTop: 13 },
});
