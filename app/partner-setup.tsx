import { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/lib/alert";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { BackHeader, FieldLabel, HamiDatePicker, HamiInput, HamiTextArea, PrimaryButton } from "@/components/hami-primitives";
import { useHami, type RelationshipType } from "@/lib/hami-context";
import { useAccount } from "@/lib/account-context";
import { encryptText, isUnlocked } from "@/lib/hami-crypto";
import { pickImageFile } from "@/lib/media-picker";
import { parseDateOnly } from "@/lib/couple-dates";
import { initialsFor } from "@/lib/utils";
import { useColors } from "@/hooks/use-colors";
import { radius, spacing, tap } from "@/lib/design-tokens";
import { trpc } from "@/lib/trpc";

const types: RelationshipType[] = ["Partner", "Family", "Friend"];

const partnerSubtypes = ["Girlfriend", "Boyfriend", "Husband", "Wife"];

const familyRelations = [
  "बुबा Father",
  "आमा Mother",
  "दाइ Elder brother",
  "दिदी Elder sister",
  "भाइ Younger brother",
  "बहिनी Younger sister",
  "बाजे Grandfather",
  "बज्यै Grandmother",
  "काका Uncle",
  "काकी Aunt",
  "मामा Maternal uncle",
  "माइजू Maternal aunt",
  "Other",
];

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.soft : colors.surface }]}
    >
      <Text style={[styles.chipText, { color: selected ? colors.foreground : colors.muted }]}>{label}</Text>
    </Pressable>
  );
}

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
  const [relationshipType, setRelationshipType] = useState<RelationshipType>(partner?.relationshipType ?? "Partner");
  const [partnerSubtype, setPartnerSubtype] = useState(partner?.relationshipType === "Partner" ? partner.relationshipSubLabel : "");
  const [familyRelation, setFamilyRelation] = useState(partner?.relationshipType === "Family" ? partner.relationshipSubLabel : "");
  const [otherRelation, setOtherRelation] = useState("");
  const [storyDate, setStoryDate] = useState(partner?.relationshipType === "Partner" ? partner.relationshipStartDate : "");
  const [birthday, setBirthday] = useState(partner?.birthday ?? "");
  const initials = initialsFor(name.trim(), "THEM");

  const choosePhoto = async () => {
    const picked = await pickImageFile({ aspect: [1, 1], quality: 0.8 });
    if (picked) setAvatarUrl(picked.uri);
  };

  const save = () => {
    if (!name.trim()) {
      showAlert("Add their name", "Enter the name of the person you are adding.");
      return;
    }
    if (relationshipType === "Partner" && !parseDateOnly(storyDate)) {
      showAlert("Pick your story start", "Choose the day your story began from the calendar.");
      return;
    }
    if (relationshipType === "Family" && familyRelation === "Other" && !otherRelation.trim()) {
      showAlert("Describe the relation", "Write how they are related to you, for example Cousin.");
      return;
    }
    const subLabel = relationshipType === "Partner" ? partnerSubtype : relationshipType === "Family" ? (familyRelation === "Other" ? otherRelation.trim() : familyRelation) : "";
    savePartner({
      name: name.trim(),
      bio: bio.trim(),
      avatarUrl,
      relationshipType,
      relationshipSubLabel: subLabel,
      relationshipStartDate: relationshipType === "Partner" ? storyDate : "",
      birthday: relationshipType === "Partner" ? "" : birthday,
    });
    // Story/anniversary sharing is a Partner-only feature; family and friend
    // entries stay on this device with birthday reminders only.
    if (relationshipType !== "Partner") {
      router.replace("/");
      return;
    }
    const connection = connectionsQuery.data?.[0] ?? null;
    const peerKey = connection?.peer?.identityPublicKey ?? null;
    if (connection && peerKey && e2eeStatus === "ready" && isUnlocked()) {
      void saveRelationship.mutateAsync({
        connectionId: connection.id,
        anniversary: encryptText(connection.id, peerKey, "dates", storyDate),
        mode: "Partner",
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

  const submitLabel = partner
    ? "Save details"
    : relationshipType === "Partner" ? "Start our story" : relationshipType === "Family" ? "Add family member" : "Add friend";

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
            {types.map((type) => <Chip key={type} label={type} selected={relationshipType === type} onPress={() => setRelationshipType(type)} />)}
          </View>
          {relationshipType === "Partner" ? (
            <>
              <FieldLabel>Who are they to you?</FieldLabel>
              <View style={styles.chips}>
                {partnerSubtypes.map((subtype) => <Chip key={subtype} label={subtype} selected={partnerSubtype === subtype} onPress={() => setPartnerSubtype(subtype)} />)}
              </View>
              <FieldLabel>When did your story begin?</FieldLabel>
              <HamiDatePicker value={storyDate} onChange={setStoryDate} placeholder="Pick your story start" />
              <Text style={[styles.helper, { color: colors.muted }]}>HAMI will show the exact years, months, and days together after you save.</Text>
            </>
          ) : null}
          {relationshipType === "Family" ? (
            <>
              <FieldLabel>How are you related?</FieldLabel>
              <View style={styles.chips}>
                {familyRelations.map((relation) => <Chip key={relation} label={relation} selected={familyRelation === relation} onPress={() => setFamilyRelation(relation)} />)}
              </View>
              {familyRelation === "Other" ? <HamiInput value={otherRelation} onChangeText={setOtherRelation} placeholder="Describe the relation (optional)" /> : null}
              <FieldLabel>Their birthday (optional)</FieldLabel>
              <HamiDatePicker value={birthday} onChange={setBirthday} placeholder="Pick their birthday" optional />
              <Text style={[styles.helper, { color: colors.muted }]}>Birthdays bring gentle reminders. Family stories never show anniversary countdowns.</Text>
            </>
          ) : null}
          {relationshipType === "Friend" ? (
            <>
              <FieldLabel>Their birthday (optional)</FieldLabel>
              <HamiDatePicker value={birthday} onChange={setBirthday} placeholder="Pick their birthday" optional />
              <Text style={[styles.helper, { color: colors.muted }]}>Birthdays bring gentle reminders — no story dates, ever.</Text>
            </>
          ) : null}
          <PrimaryButton label={submitLabel} icon="heart.fill" onPress={save} />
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
