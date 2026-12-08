import { useEffect, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/lib/alert";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { BackHeader, FieldLabel, HamiInput, HamiTextArea, PrimaryButton, TextButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";
import { parseDateOnly } from "@/lib/couple-dates";
import { decryptText, encryptMediaWithDek, encryptText, HamiCryptoError, isUnlocked, newMediaDek, wrapDek } from "@/lib/hami-crypto";
import { decodeAndValidateImage, pickImageFile } from "@/lib/media-picker";
import { initialsFor } from "@/lib/utils";
import { radius, shadows, spacing, tap } from "@/lib/design-tokens";
import { trpc } from "@/lib/trpc";

export default function ProfileSettingsScreen() {
  const colors = useColors();
  const router = useRouter();
  const { profile, hamiProfile, updateProfile, e2eeStatus } = useAccount();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [city, setCity] = useState(hamiProfile?.city ?? "");
  const [timezone, setTimezone] = useState(hamiProfile?.timezone ?? "");
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl ?? "");
  const [dob, setDob] = useState("");
  const [initialDob, setInitialDob] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const initials = initialsFor(displayName.trim(), "YOU");
  const utils = trpc.useUtils();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const meQuery = trpc.profile.me.useQuery(undefined, { refetchOnWindowFocus: false });
  const issueAvatarUrl = trpc.profile.issueAvatarUploadUrl.useMutation();
  const setAvatar = trpc.profile.setAvatar.useMutation();
  const cryptoReady = e2eeStatus === "ready" && isUnlocked();

  useEffect(() => {
    if (initialDob !== null || !meQuery.data || !cryptoReady) return;
    const cipher = (meQuery.data as { dobPersonal?: string | null }).dobPersonal ?? null;
    if (!cipher) {
      setInitialDob("");
      return;
    }
    try {
      const plaintext = decryptText(null, null, "dates", cipher);
      setDob(parseDateOnly(plaintext) ? plaintext : "");
      setInitialDob(parseDateOnly(plaintext) ? plaintext : "");
    } catch (error) {
      if (error instanceof HamiCryptoError) setInitialDob("");
      else throw error;
    }
  }, [meQuery.data, cryptoReady, initialDob]);

  const chooseAvatar = async () => {
    const picked = await pickImageFile({ aspect: [1, 1], quality: 0.8, base64: true });
    if (!picked?.base64) return;
    if (!isUnlocked()) {
      showAlert("Keys locked", "Unlock with your recovery phrase before changing your photo.");
      return;
    }
    let validated: { bytes: Uint8Array; mimeType: "image/jpeg" | "image/png" | "image/webp" };
    try {
      validated = decodeAndValidateImage(picked.base64, 5_000_000, "photo");
    } catch (error) {
      showAlert("Photo not saved", error instanceof Error ? error.message : "That file could not be read.");
      return;
    }
    const { bytes, mimeType: sniffed } = validated;
    setBusy(true);
    const dek = newMediaDek();
    try {
      const connection = connectionsQuery.data?.[0] ?? null;
      const peerKey = connection?.peer?.identityPublicKey ?? null;
      const ciphertext = encryptMediaWithDek(dek, bytes);
      const issued = await issueAvatarUrl.mutateAsync({ mimeType: sniffed, byteSize: ciphertext.byteLength });
      const put = await fetch(issued.url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: ciphertext as unknown as BodyInit });
      if (!put.ok) throw new Error("upload failed");
      const saved = await setAvatar.mutateAsync({
        storageKey: issued.key,
        mimeType: sniffed,
        wrappedDekPersonal: wrapDek(null, null, dek),
        wrappedDekConnection: connection && peerKey ? wrapDek(connection.id, peerKey, dek) : null,
      });
      setAvatarUrl(saved.avatarUrl ?? "");
      await utils.profile.me.invalidate();
    } catch {
      showAlert("Photo not saved", "Please try again when you have a stable connection.");
    } finally {
      dek.fill(0);
      setBusy(false);
    }
  };

  const save = async () => {
    if (!displayName.trim()) {
      showAlert("Add your name", "Your display name cannot be empty.");
      return;
    }
    const cleanDob = dob.trim();
    if (cleanDob && !parseDateOnly(cleanDob)) {
      showAlert("Check your birthday", "Use the YYYY-MM-DD format, for example 1998-04-23.");
      return;
    }
    if (cleanDob && cleanDob > new Date().toISOString().slice(0, 10)) {
      showAlert("Check your birthday", "Your birthday can't be in the future.");
      return;
    }
    const dobDirty = initialDob !== null && cleanDob !== initialDob;
    if (dobDirty && !cryptoReady) {
      showAlert("Keys locked", "Unlock with your recovery phrase before saving your birthday.");
      return;
    }
    setBusy(true);
    try {
      let dateOfBirthPersonal: string | null | undefined;
      let dateOfBirthConnection: string | null | undefined;
      if (dobDirty) {
        const connection = connectionsQuery.data?.[0] ?? null;
        const peerKey = connection?.peer?.identityPublicKey ?? null;
        dateOfBirthPersonal = cleanDob ? encryptText(null, null, "dates", cleanDob) : null;
        dateOfBirthConnection = cleanDob && connection && peerKey ? encryptText(connection.id, peerKey, "dates", cleanDob) : null;
      }
      await updateProfile({ displayName: displayName.trim(), bio: bio.trim(), city: city.trim(), timezone: timezone.trim(), avatarUrl, dateOfBirthPersonal, dateOfBirthConnection });
      router.back();
    } catch {
      showAlert("Could not save", "Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <BackHeader eyebrow="YOUR PROFILE" title="Profile settings" onBack={() => router.back()} />
          <View style={styles.avatarWrap}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, { backgroundColor: colors.soft }]}>
                <Text style={[styles.avatarText, { color: colors.primary }]}>{initials}</Text>
              </View>
            )}
            <Pressable onPress={chooseAvatar} style={({ pressed }) => [styles.avatarButton, { backgroundColor: colors.primary }, pressed && styles.pressed]}>
              <Text style={[styles.avatarButtonText, { color: colors.onPrimary }]}>{busy ? "Saving…" : "Change photo"}</Text>
            </Pressable>
            <Text style={[styles.avatarHint, { color: colors.muted }]}>Photos are encrypted before upload. Only you two can view them.</Text>
          </View>
          <FieldLabel>Display name</FieldLabel>
          <HamiInput value={displayName} onChangeText={setDisplayName} placeholder="Your name" />
          <FieldLabel>Bio</FieldLabel>
          <HamiTextArea value={bio} onChangeText={setBio} placeholder="A short line about you" maxLength={160} style={styles.bio} />
          <Text style={[styles.counter, { color: colors.muted }]}>{bio.length}/160</Text>
          <FieldLabel>City</FieldLabel>
          <HamiInput value={city} onChangeText={setCity} placeholder="Where are you?" />
          <FieldLabel>Timezone</FieldLabel>
          <HamiInput value={timezone} onChangeText={setTimezone} autoCapitalize="none" placeholder="Asia/Kathmandu" />
          <FieldLabel>Date of birth</FieldLabel>
          <HamiInput value={dob} onChangeText={setDob} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
          <Text style={[styles.dobHint, { color: colors.muted }]}>Only your connected partner can see this. Encrypted end-to-end.</Text>
          <View style={[styles.privacyCard, shadows.card, { backgroundColor: colors.peach, borderColor: colors.border }]}>
            <Text style={[styles.privacyTitle, { color: colors.foreground }]}>Private by default</Text>
            <Text style={[styles.privacyBody, { color: colors.foreground }]}>Your profile details are only shared with your partner after you connect. Only you two can read what you share.</Text>
          </View>
          <PrimaryButton label={busy ? "Saving…" : "Save changes"} icon="checkmark" onPress={save} />
          <TextButton label="Cancel" onPress={() => router.back()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingBottom: 30 },
  avatarWrap: { alignItems: "center", marginVertical: spacing.xxl },
  avatar: { width: 104, height: 104, borderRadius: 52, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 29, fontWeight: "900", letterSpacing: 1 },
  avatarButton: { marginTop: spacing.md, borderRadius: radius.full, paddingHorizontal: spacing.lg, minHeight: tap.min, alignItems: "center", justifyContent: "center" },
  avatarButtonText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  avatarHint: { fontSize: 11, lineHeight: 15, marginTop: spacing.sm, textAlign: "center" },
  dobHint: { fontSize: 11, lineHeight: 15, marginTop: spacing.sm },
  counter: { alignSelf: "flex-end", fontSize: 11, lineHeight: 15, marginTop: 5 },
  bio: { minHeight: 105 },
  privacyCard: { borderWidth: 1, borderRadius: radius.lg, padding: 15, marginVertical: spacing.xl },
  privacyTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  privacyBody: { fontSize: 13, lineHeight: 19, marginTop: 5 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
});