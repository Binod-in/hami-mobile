import { useState } from "react";
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";

import { ScreenContainer } from "@/components/screen-container";
import { IconButton, PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";
import { encryptMediaWithDek, isUnlocked, newMediaDek, sniffImageMimeType, wrapDek } from "@/lib/hami-crypto";
import { base64ToBytes } from "@/shared/crypto";
import { trpc } from "@/lib/trpc";

export default function ProfileSettingsScreen() {
  const colors = useColors();
  const router = useRouter();
  const { profile, hamiProfile, updateProfile } = useAccount();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [city, setCity] = useState(hamiProfile?.city ?? "");
  const [timezone, setTimezone] = useState(hamiProfile?.timezone ?? "");
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl ?? "");
  const [busy, setBusy] = useState(false);
  const initials = displayName.trim() ? displayName.trim().slice(0, 2).toUpperCase() : "YOU";
  const utils = trpc.useUtils();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const issueAvatarUrl = trpc.profile.issueAvatarUploadUrl.useMutation();
  const setAvatar = trpc.profile.setAvatar.useMutation();

  const chooseAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.8, base64: true });
    if (result.canceled || !result.assets[0]?.base64) return;
    if (!isUnlocked()) {
      Alert.alert("Keys locked", "Unlock with your recovery phrase before changing your photo.");
      return;
    }
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(result.assets[0].base64);
    } catch {
      Alert.alert("Photo not saved", "That file could not be read.");
      return;
    }
    const sniffed = sniffImageMimeType(bytes);
    if (!sniffed || bytes.byteLength > 5_000_000) {
      Alert.alert("Photo not saved", "Choose a JPEG, PNG, or WebP photo smaller than 5 MB.");
      return;
    }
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
      Alert.alert("Photo not saved", "Please try again when you have a stable connection.");
    } finally {
      dek.fill(0);
      setBusy(false);
    }
  };

  const save = async () => {
    if (!displayName.trim()) {
      Alert.alert("Add your name", "Your display name cannot be empty.");
      return;
    }
    setBusy(true);
    try {
      await updateProfile({ displayName: displayName.trim(), bio: bio.trim(), city: city.trim(), timezone: timezone.trim(), avatarUrl });
      router.back();
    } catch {
      Alert.alert("Could not save", "Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}><View style={styles.header}><IconButton name="chevron.left" accessibilityLabel="Go back" onPress={() => router.back()} /><View style={styles.headerCopy}><Text style={[styles.eyebrow, { color: colors.primary }]}>YOUR PROFILE</Text><Text style={[styles.title, { color: colors.foreground }]}>Profile settings</Text></View><View style={{ width: 42 }} /></View><View style={styles.avatarWrap}>{avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatar} /> : <View style={[styles.avatar, { backgroundColor: "#F4E1E4" }]}><Text style={[styles.avatarText, { color: colors.primary }]}>{initials}</Text></View>}<Pressable onPress={chooseAvatar} style={({ pressed }) => [styles.avatarButton, { backgroundColor: colors.primary }, pressed && styles.pressed]}><Text style={styles.avatarButtonText}>{busy ? "Saving…" : "Change photo"}</Text></Pressable><Text style={[styles.avatarHint, { color: colors.muted }]}>Photos are encrypted before upload. Only you two can view them.</Text></View><Text style={[styles.label, { color: colors.muted }]}>Display name</Text><TextInput value={displayName} onChangeText={setDisplayName} placeholder="Your name" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} /><Text style={[styles.label, { color: colors.muted }]}>Bio</Text><TextInput value={bio} onChangeText={setBio} placeholder="A short line about you" placeholderTextColor={colors.muted} multiline maxLength={160} style={[styles.input, styles.bio, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} /><Text style={[styles.counter, { color: colors.muted }]}>{bio.length}/160</Text><Text style={[styles.label, { color: colors.muted }]}>City</Text><TextInput value={city} onChangeText={setCity} placeholder="Where are you?" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} /><Text style={[styles.label, { color: colors.muted }]}>Timezone</Text><TextInput value={timezone} onChangeText={setTimezone} autoCapitalize="none" placeholder="Asia/Kathmandu" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]} /><View style={[styles.privacyCard, { backgroundColor: "#F7EEE8", borderColor: "#EED7D4" }]}><Text style={[styles.privacyTitle, { color: colors.foreground }]}>Private by default</Text><Text style={[styles.privacyBody, { color: colors.muted }]}>Your profile details are only shared with your partner after you connect. Only you two can read what you share.</Text></View><PrimaryButton label={busy ? "Saving…" : "Save changes"} icon="checkmark" onPress={save} /><Pressable onPress={() => router.back()} style={styles.cancel}><Text style={[styles.cancelText, { color: colors.muted }]}>Cancel</Text></Pressable></ScrollView></ScreenContainer>;
}

const styles = StyleSheet.create({ content: { paddingBottom: 30 }, header: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }, headerCopy: { flex: 1, marginHorizontal: 10 }, eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginBottom: 5 }, title: { fontSize: 27, lineHeight: 32, fontWeight: "800" }, avatarWrap: { alignItems: "center", marginVertical: 28 }, avatar: { width: 104, height: 104, borderRadius: 52, alignItems: "center", justifyContent: "center" }, avatarText: { fontSize: 29, fontWeight: "900", letterSpacing: 1 }, avatarButton: { marginTop: 12, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }, avatarButtonText: { color: "#FFF9F7", fontSize: 12, fontWeight: "800" }, avatarHint: { fontSize: 10, marginTop: 8, textAlign: "center" }, label: { fontSize: 11, fontWeight: "800", marginBottom: 7, marginTop: 14 }, input: { minHeight: 50, borderRadius: 15, borderWidth: 1, paddingHorizontal: 14, fontSize: 14 }, bio: { minHeight: 105, paddingTop: 14, textAlignVertical: "top" }, counter: { alignSelf: "flex-end", fontSize: 10, marginTop: 5 }, privacyCard: { borderWidth: 1, borderRadius: 18, padding: 15, marginVertical: 23 }, privacyTitle: { fontSize: 13, fontWeight: "800" }, privacyBody: { fontSize: 12, lineHeight: 18, marginTop: 5 }, cancel: { alignItems: "center", paddingVertical: 15 }, cancelText: { fontSize: 13, fontWeight: "700" }, pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
});
