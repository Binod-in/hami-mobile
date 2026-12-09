import { useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { ActionRow, Avatar, BackHeader, BottomSheet, SheetHeader, Surface } from "@/components/hami-primitives";
import { RecoveryView } from "@/components/recovery-view";
import { useAccount } from "@/lib/account-context";
import { decryptText, HamiCryptoError, isUnlocked } from "@/lib/hami-crypto";
import { parseDateOnly } from "@/lib/couple-dates";
import { initialsFor } from "@/lib/utils";
import { useColors } from "@/hooks/use-colors";
import { radius, spacing } from "@/lib/design-tokens";
import { trpc } from "@/lib/trpc";

function formatBirthday(value: string): string {
  const parsed = parseDateOnly(value);
  if (!parsed) return value;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function ProfileScreen() {
  const colors = useColors();
  const router = useRouter();
  const { profile, hamiProfile, e2eeStatus } = useAccount();
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const meQuery = trpc.profile.me.useQuery(undefined, { refetchOnWindowFocus: false });
  const cryptoReady = e2eeStatus === "ready" && isUnlocked();

  const birthday = useMemo(() => {
    const cipher = (meQuery.data as { dobPersonal?: string | null } | null)?.dobPersonal ?? null;
    if (!cipher) return "Not set";
    if (!cryptoReady) return "Locked on this device";
    try {
      const plaintext = decryptText(null, null, "dates", cipher);
      return parseDateOnly(plaintext) ? formatBirthday(plaintext) : "Not set";
    } catch (error) {
      if (error instanceof HamiCryptoError) return "Locked on this device";
      throw error;
    }
  }, [meQuery.data, cryptoReady]);

  const displayName = profile?.displayName || "You";
  const bio = profile?.bio || "No bio yet — add a short line about you.";
  const city = hamiProfile?.city || "Not set";

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <BackHeader eyebrow="MY PROFILE" title="My profile" subtitle="Only you can see this. Your partner sees what you share after connecting." onBack={() => router.back()} />
        <View style={styles.identity}>
          <Avatar initials={initialsFor(profile?.displayName, "YOU")} size={96} avatarUrl={profile?.avatarUrl} />
          <Text style={[styles.name, { color: colors.foreground }]}>{displayName}</Text>
          <Text style={[styles.bio, { color: colors.muted }]}>{bio}</Text>
        </View>
        <Surface style={styles.details}>
          <View style={styles.detailRow}>
            <Text style={[styles.detailLabel, { color: colors.muted }]}>CITY</Text>
            <Text style={[styles.detailValue, { color: colors.foreground }]}>{city}</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.detailRow}>
            <Text style={[styles.detailLabel, { color: colors.muted }]}>DATE OF BIRTH</Text>
            <Text style={[styles.detailValue, { color: colors.foreground }]}>{birthday}</Text>
          </View>
        </Surface>
        <View style={styles.actions}>
          <ActionRow icon="◎" title="Edit profile" detail="Photo, name, bio, city, and birthday" onPress={() => router.push("/profile-settings")} />
          <ActionRow icon="◈" title="View recovery phrase" detail="Requires your password or biometrics" onPress={() => setRecoveryOpen(true)} />
        </View>
      </ScrollView>

      <Modal visible={recoveryOpen} animationType="slide" transparent onRequestClose={() => setRecoveryOpen(false)}>
        <BottomSheet>
          <SheetHeader eyebrow="YOUR ACCOUNT" title="Recovery phrase" onClose={() => setRecoveryOpen(false)} />
          <RecoveryView />
        </BottomSheet>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxxl },
  identity: { alignItems: "center", marginTop: spacing.xxl, marginBottom: spacing.xl },
  name: { fontSize: 24, lineHeight: 30, fontWeight: "800", letterSpacing: -0.4, marginTop: spacing.md, textAlign: "center" },
  bio: { fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: "center", paddingHorizontal: spacing.xl },
  details: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.lg },
  detailRow: { paddingVertical: spacing.md },
  detailLabel: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.4 },
  detailValue: { fontSize: 16, lineHeight: 22, fontWeight: "700", marginTop: 5 },
  divider: { height: 1 },
  actions: { marginTop: spacing.xl },
});
