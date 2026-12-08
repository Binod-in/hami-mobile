import { useState } from "react";
import { FlatList, Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { BackHeader, EmptyState, HamiInput, PrimaryButton } from "@/components/hami-primitives";
import { useHami } from "@/lib/hami-context";
import { pickImageFile } from "@/lib/media-picker";
import { useColors } from "@/hooks/use-colors";
import { radius, shadows, spacing } from "@/lib/design-tokens";

export default function GalleryScreen() {
  const colors = useColors();
  const router = useRouter();
  const { partner, gallery, addGalleryPhoto } = useHami();
  const [caption, setCaption] = useState("");
  const [pendingUri, setPendingUri] = useState("");

  const choosePhoto = async () => {
    const picked = await pickImageFile();
    if (picked) setPendingUri(picked.uri);
  };

  const savePhoto = () => { if (!pendingUri) return; addGalleryPhoto({ uri: pendingUri, caption: caption.trim(), uploadedBy: "you" }); setPendingUri(""); setCaption(""); };

  if (!partner) {
    return (
      <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
        <View style={styles.emptyWrap}>
          <EmptyState
            glyph="▧"
            title="Your gallery begins after connection."
            body="Add a person first, then you can keep photos and captions together in one private space."
            action={<PrimaryButton label="Add your person" icon="heart.fill" onPress={() => router.push("/partner-setup")} />}
          />
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <BackHeader eyebrow={`WITH ${partner.name.toUpperCase()}`} title="Our gallery" subtitle="A private shelf for the moments you keep together." onBack={() => router.back()} />
        <Pressable onPress={choosePhoto} accessibilityRole="button" style={[styles.addCard, shadows.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text style={[styles.addIcon, { color: colors.primary }]}>＋</Text>
          <Text style={[styles.addTitle, { color: colors.foreground }]}>Add a shared photo</Text>
          <Text style={[styles.addBody, { color: colors.muted }]}>Choose from your library</Text>
        </Pressable>
        {pendingUri ? (
          <View style={[styles.composer, shadows.card, { backgroundColor: colors.peach, borderColor: colors.border }]}>
            <Image source={{ uri: pendingUri }} style={styles.preview} />
            <View style={styles.composerCopy}>
              <HamiInput value={caption} onChangeText={setCaption} placeholder="Add a caption" style={styles.captionInput} />
              <PrimaryButton label="Save to gallery" icon="checkmark" onPress={savePhoto} />
            </View>
          </View>
        ) : null}
        <FlatList
          data={gallery}
          keyExtractor={(item) => item.id}
          numColumns={2}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.grid}
          ListEmptyComponent={<EmptyState glyph="▧" title="No photos yet" body="Your first shared photo is waiting here." />}
          renderItem={({ item }) => (
            <View style={[styles.photoCard, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Image source={{ uri: item.uri }} style={[styles.photo, { backgroundColor: colors.soft }]} />
              <Text style={[styles.photoCaption, { color: colors.foreground }]}>{item.caption || "A moment worth keeping"}</Text>
              <Text style={[styles.photoMeta, { color: colors.muted }]}>{item.uploadedBy === "you" ? "Added by you" : `Added by ${partner.name}`}</Text>
            </View>
          )}
        />
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  emptyWrap: { flex: 1, justifyContent: "center", paddingBottom: 60 },
  addCard: { borderWidth: 1, borderStyle: "dashed", borderRadius: radius.lg, padding: 17, marginTop: spacing.xl },
  addIcon: { fontSize: 25, fontWeight: "800" },
  addTitle: { fontSize: 15, lineHeight: 20, fontWeight: "800", marginTop: 5 },
  addBody: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  composer: { borderWidth: 1, borderRadius: 19, padding: spacing.md, marginTop: 13, flexDirection: "row" },
  preview: { width: 92, height: 118, borderRadius: 13 },
  composerCopy: { flex: 1, marginLeft: spacing.md, justifyContent: "space-between", gap: spacing.sm },
  captionInput: { marginBottom: 0 },
  row: { gap: 10 },
  grid: { paddingVertical: 18, paddingBottom: 30 },
  photoCard: { flex: 1, borderRadius: 17, borderWidth: 1, overflow: "hidden", marginBottom: 10 },
  photo: { width: "100%", aspectRatio: 1 },
  photoCaption: { fontSize: 13, lineHeight: 17, fontWeight: "800", paddingHorizontal: 10, paddingTop: 9 },
  photoMeta: { fontSize: 11, lineHeight: 15, paddingHorizontal: 10, paddingBottom: 11, paddingTop: 4 },
});
