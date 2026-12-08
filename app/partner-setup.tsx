import { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/lib/alert";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { BackHeader, FieldLabel, HamiInput, HamiTextArea, PrimaryButton } from "@/components/hami-primitives";
import { useHami, type PartnerProfile } from "@/lib/hami-context";
import { useAccount } from "@/lib/account-context";
import { encryptText, isUnlocked } from "@/lib/hami-crypto";
import { pickImageFile } from "@/lib/media-picker";
import { initialsFor } from "@/lib/utils";
import { useColors } from "@/hooks/use-colors";
import { radius, spacing, tap } from "@/lib/design-tokens";
import { trpc } from "@/lib/trpc";

const types: PartnerProfile["relationshipType"][] = ["Partner", "Family", "Friends", "Private group"];

export default function PartnerSetupScreen() {
  const colors = useColors();
  const router = useRouter();
  const { partner, savePartner } = useHami();
  const { e2eeStatus } = useAccount();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const saveRelationship = trpc.relationships.save.useMutation();
  const [name, setName] = useState(partner?.name ?? "");
  const [bio, setBio] = useState(partner?.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState(partner?.avatarUrl ?? "");
  const [relationshipType, setRelationshipType] = useState<PartnerProfile["relationshipType"]>(partner?.relationshipType ?? "Partner");
  const [startDate, setStartDate] = useState(partner?.relationshipStartDate ?? "");
  const initials = initialsFor(name.trim(), "THEM");

  const choosePhoto = async () => {
    const picked = await pickImageFile({ aspect: [1, 1], quality: 0.8 });
    if (picked) setAvatarUrl(picked.uri);
  };

  const save = () => {
    if (!name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(startDate.trim()) || Number.isNaN(new Date(startDate).getTime())) {
      showAlert("Add the missing details", "Enter their name and a valid start date in YYYY-MM-DD format.");
      return;
    }
    savePartner({ name: name.trim(), bio: bio.trim(), avatarUrl, relationshipType, relationshipStartDate: startDate.trim() });
    const connection = connectionsQuery.data?.[0] ?? null;
    const peerKey = connection?.peer?.identityPublicKey ?? null;
    if (connection && peerKey && e2eeStatus === "ready" && isUnlocked()) {
      void saveRelationship.mutateAsync({
        connectionId: connection.id,
        anniversary: encryptText(connection.id, peerKey, "dates", startDate.trim()),
        mode: relationshipType,
      }).then(
        () => router.replace("/"),
        () => {
          showAlert("Anniversary not shared", "Your details are saved on this device, but the shared anniversary didn't save. Check your connection and re-save.");
          router.replace("/");
        },
      );
      return;
    }
    router.replace("/");
  };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <BackHeader
            eyebrow="YOUR SHARED STORY"
            title={partner ? "Edit their profile" : "Add your person"}
            subtitle="Only connect someone when you’re ready. These details stay private."
            onBack={() => router.back()}
          />
          <View style={styles.avatarWrap}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, { backgroundColor: colors.soft }]}>
                <Text style={[styles.avatarText, { color: colors.primary }]}>{initials}</Text>
              </View>
            )}
            <Pressable onPress={choosePhoto} style={({ pressed }) => [styles.photoButton, { backgroundColor: colors.primary }, pressed && styles.pressed]}>
              <Text style={[styles.photoText, { color: colors.onPrimary }]}>Add photo</Text>
            </Pressable>
          </View>
          <FieldLabel>Their name</FieldLabel>
          <HamiInput value={name} onChangeText={setName} placeholder="Partner, family member, or friend" />
          <FieldLabel>A little about them</FieldLabel>
          <HamiTextArea value={bio} onChangeText={setBio} placeholder="What makes them special?" maxLength={160} style={styles.bio} />
          <FieldLabel>What are they to you?</FieldLabel>
          <View style={styles.chips}>
            {types.map((type) => (
              <Pressable
                key={type}
                accessibilityRole="button"
                accessibilityState={{ selected: relationshipType === type }}
                onPress={() => setRelationshipType(type)}
                style={[styles.chip, { borderColor: relationshipType === type ? colors.primary : colors.border, backgroundColor: relationshipType === type ? colors.soft : colors.surface }]}
              >
                <Text style={[styles.chipText, { color: relationshipType === type ? colors.foreground : colors.muted }]}>{type}</Text>
              </Pressable>
            ))}
          </View>
          <FieldLabel>When did your story begin?</FieldLabel>
          <HamiInput value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
          <Text style={[styles.helper, { color: colors.muted }]}>HAMI will show the exact years, months, and days together after you save.</Text>
          <PrimaryButton label={partner ? "Save partner details" : "Start our story"} icon="heart.fill" onPress={save} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingBottom: spacing.xxxl },
  avatarWrap: { alignItems: "center", marginVertical: spacing.xxl },
  avatar: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 27, fontWeight: "900" },
  photoButton: { borderRadius: radius.full, paddingHorizontal: spacing.lg, minHeight: tap.min, alignItems: "center", justifyContent: "center", marginTop: spacing.md },
  photoText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.sm },
  chip: { borderRadius: radius.full, borderWidth: 1, paddingHorizontal: spacing.md, minHeight: tap.min, alignItems: "center", justifyContent: "center" },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  bio: { minHeight: 96 },
  helper: { fontSize: 12, lineHeight: 17, marginTop: spacing.sm, marginBottom: spacing.lg },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
});