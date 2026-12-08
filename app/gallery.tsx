import { useEffect, useMemo, useState } from "react";
import { FlatList, Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/lib/alert";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { BackHeader, EmptyState, HamiInput, LoadingState, PrimaryButton } from "@/components/hami-primitives";
import { VideoBubble, formatDuration } from "@/components/video-bubble";

import { useHami } from "@/lib/hami-context";
import { pickMediaFile, readMediaBytes, validateMediaBytes } from "@/lib/media-picker";
import { decryptMedia, decryptText, encryptMedia, encryptText, HamiCryptoError, isUnlocked } from "@/lib/hami-crypto";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";
import { bytesToBase64 } from "@/shared/crypto";
import { trpc } from "@/lib/trpc";
import { radius, shadows, spacing } from "@/lib/design-tokens";

type GalleryItem = {
  id: string;
  mimeType: string;
  isVideo: boolean;
  imageUri: string | null;
  imagePending: boolean;
  caption: string;
  meta: string;
  durationMs: number | null;
  video: { url: string; wrappedDek: string; mimeType: string } | null;
  locked: boolean;
};

export default function GalleryScreen() {
  const colors = useColors();
  const router = useRouter();
  const { partner } = useHami();
  const { userId, e2eeStatus } = useAccount();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const connection = connectionsQuery.data?.[0] ?? null;
  const peerKey = connection?.peer?.identityPublicKey ?? null;
  const partnerName = partner?.name || connection?.peer?.displayName || "Your person";
  const cryptoReady = e2eeStatus === "ready" && isUnlocked();

  const galleryQuery = trpc.gallery.list.useQuery(
    { connectionId: connection?.id ?? "" },
    { enabled: Boolean(connection), refetchOnWindowFocus: false },
  );
  const utils = trpc.useUtils();
  const issueMutation = trpc.gallery.issueUploadUrl.useMutation();
  const attachMutation = trpc.gallery.attach.useMutation({ onSuccess: () => utils.gallery.list.invalidate() });
  const removeMutation = trpc.gallery.remove.useMutation({ onSuccess: () => utils.gallery.list.invalidate() });

  const [caption, setCaption] = useState("");
  const [pendingUri, setPendingUri] = useState("");
  const [pendingKind, setPendingKind] = useState<"image" | "video">("image");
  const [pendingMeta, setPendingMeta] = useState<{ width: number; height: number; durationMs: number | null }>({ width: 0, height: 0, durationMs: null });
  const [uploading, setUploading] = useState(false);
  const [imageCache, setImageCache] = useState<Record<string, string | null>>({});

  const items = useMemo<GalleryItem[]>(() => {
    const rows = galleryQuery.data?.items ?? [];
    return rows.map((row) => {
      const isVideo = row.mimeType.startsWith("video/");
      const mine = row.uploadedBy === userId;
      const base = {
        id: String(row.id),
        mimeType: row.mimeType,
        isVideo,
        meta: mine ? "Added by you" : `Added by ${row.uploader?.displayName || partnerName}`,
        durationMs: (row.durationMs ?? null) as number | null,
        video: row.url ? { url: row.url, wrappedDek: row.wrappedDek, mimeType: row.mimeType } : null,
      };
      if (!cryptoReady) {
        return { ...base, imageUri: null, imagePending: false, caption: "Locked photo", locked: true };
      }
      try {
        const captionText = row.caption ? decryptText(connection?.id ?? null, peerKey, "gallery", row.caption) : "A moment worth keeping";
        if (isVideo) return { ...base, imageUri: null, imagePending: false, caption: captionText, locked: false };
        const cached = imageCache[String(row.id)];
        if (cached === undefined) return { ...base, imageUri: null, imagePending: true, caption: captionText, locked: false };
        if (cached === null) return { ...base, imageUri: null, imagePending: false, caption: captionText, locked: true };
        return { ...base, imageUri: cached, imagePending: false, caption: captionText, locked: false };
      } catch (error) {
        if (error instanceof HamiCryptoError) {
          return { ...base, imageUri: null, imagePending: false, caption: "Couldn't decrypt this photo.", locked: true };
        }
        throw error;
      }
    });
  }, [galleryQuery.data, cryptoReady, userId, peerKey, connection?.id, imageCache, partnerName]);

  useEffect(() => {
    const rows = galleryQuery.data?.items ?? [];
    const pending = rows.filter((row) => !row.mimeType.startsWith("video/") && (row as { url?: string | null }).url && imageCache[String(row.id)] === undefined);
    if (pending.length === 0 || !cryptoReady || !connection) return;
    let cancelled = false;
    void (async () => {
      for (const row of pending) {
        const url = (row as unknown as { url?: string }).url;
        if (!url) continue;
        try {
          const response = await fetch(url);
          const buffer = await response.arrayBuffer();
          const plaintext = decryptMedia(connection.id, peerKey, new Uint8Array(buffer), row.wrappedDek);
          const uri = `data:${row.mimeType};base64,${bytesToBase64(plaintext)}`;
          if (!cancelled) setImageCache((current) => ({ ...current, [String(row.id)]: uri }));
        } catch {
          if (!cancelled) setImageCache((current) => ({ ...current, [String(row.id)]: null }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [galleryQuery.data, cryptoReady, connection?.id, peerKey]);

  const chooseFile = async () => {
    const picked = await pickMediaFile();
    if (picked) {
      setPendingUri(picked.uri);
      setPendingKind(picked.mediaType);
      setPendingMeta({ width: picked.width, height: picked.height, durationMs: picked.durationMs });
    }
  };

  const savePhoto = async () => {
    if (!pendingUri || !connection || uploading) return;
    let validated: { bytes: Uint8Array; mimeType: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime" | "video/webm" };
    try {
      validated = validateMediaBytes(await readMediaBytes(pendingUri), pendingKind === "video" ? "video" : "photo");
    } catch (error) {
      showAlert("Not saved", error instanceof Error ? error.message : "That file could not be read.");
      return;
    }
    if (!cryptoReady || !peerKey) {
      showAlert("Not ready yet", "Unlock your keys and wait for your partner's encryption setup first.");
      return;
    }
    setUploading(true);
    try {
      const encrypted = encryptMedia(connection.id, peerKey, validated.bytes);
      const issued = await issueMutation.mutateAsync({ connectionId: connection.id, mimeType: validated.mimeType, byteSize: encrypted.ciphertext.byteLength });
      const put = await fetch(issued.url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: encrypted.ciphertext as unknown as BodyInit });
      if (!put.ok) throw new Error("upload failed");
      await attachMutation.mutateAsync({
        connectionId: connection.id,
        storageKey: issued.key,
        caption: caption.trim() ? encryptText(connection.id, peerKey, "gallery", caption.trim()) : null,
        mimeType: validated.mimeType,
        wrappedDek: encrypted.wrappedDek,
        width: pendingMeta.width || undefined,
        height: pendingMeta.height || undefined,
        durationMs: pendingMeta.durationMs ?? undefined,
      });
      setPendingUri("");
      setCaption("");
      setPendingKind("image");
    } catch {
      showAlert("Not saved", "Please try again when you have a stable connection.");
    } finally {
      setUploading(false);
    }
  };

  const confirmRemove = (id: string) => {
    showAlert("Remove this photo?", "It will be removed for both of you.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Remove", style: "destructive", onPress: () => {
          void removeMutation.mutateAsync({ id }).catch(() => showAlert("Could not remove", "Please try again when you have a stable connection."));
        },
      },
    ]);
  };

  // Media requires an accepted server connection, not just a local profile.
  if (!connection) {
    return (
      <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
        <View style={styles.emptyWrap}>
          <EmptyState
            glyph="▧"
            title="Your gallery begins after connection."
            body="Connect with your partner first, then you can keep photos and captions together in one private space."
            action={<PrimaryButton label="Invite your person" icon="paperplane.fill" onPress={() => router.push("/invite")} />}
          />
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <BackHeader eyebrow={`WITH ${partnerName.toUpperCase()}`} title="Our gallery" subtitle="A private shelf for the moments you keep together." onBack={() => router.back()} />
        <Pressable onPress={chooseFile} accessibilityRole="button" accessibilityLabel="Add a shared photo or video" style={[styles.addCard, shadows.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text style={[styles.addIcon, { color: colors.primary }]}>＋</Text>
          <Text style={[styles.addTitle, { color: colors.foreground }]}>Add a shared photo or video</Text>
          <Text style={[styles.addBody, { color: colors.muted }]}>Photos up to 10 MB · videos up to 100 MB</Text>
        </Pressable>
        {pendingUri ? (
          <View style={[styles.composer, shadows.card, { backgroundColor: colors.peach, borderColor: colors.border }]}>
            {pendingKind === "video" ? (
              <View style={[styles.previewTile, { backgroundColor: colors.soft }]}>
                <Text style={[styles.previewGlyph, { color: colors.primary }]}>▶</Text>
              </View>
            ) : (
              <Image source={{ uri: pendingUri }} style={styles.preview} />
            )}
            <View style={styles.composerCopy}>
              <HamiInput value={caption} onChangeText={setCaption} placeholder="Add a caption" style={styles.captionInput} />
              <PrimaryButton label={uploading ? "Saving…" : "Save to gallery"} icon="checkmark" onPress={savePhoto} />
            </View>
          </View>
        ) : null}
        {galleryQuery.isLoading ? (
          <LoadingState label="Loading your gallery…" />
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            numColumns={2}
            columnWrapperStyle={styles.row}
            contentContainerStyle={styles.grid}
            ListEmptyComponent={<EmptyState glyph="▧" title="No photos yet" body="Your first shared photo is waiting here." />}
            renderItem={({ item }) => (
              <Pressable onLongPress={() => confirmRemove(item.id)} delayLongPress={500} style={[styles.photoCard, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {item.isVideo ? (
                  item.locked && !item.video ? (
                    <View style={[styles.lockedTile, { backgroundColor: colors.soft }]}><Text style={[styles.lockedText, { color: colors.muted }]}>Locked</Text></View>
                  ) : (
                    <VideoBubble cacheId={`gal-${item.id}`} durationMs={item.durationMs} source={item.video} connId={connection.id} peerKey={peerKey} style={styles.gridVideo} />
                  )
                ) : item.imageUri ? (
                  <Image source={{ uri: item.imageUri }} style={styles.photo} />
                ) : (
                  <View style={[styles.lockedTile, { backgroundColor: colors.soft }]}>
                    <Text style={[styles.lockedText, { color: colors.muted }]}>{item.imagePending ? "Loading…" : item.locked ? "Locked" : ""}</Text>
                  </View>
                )}
                <Text style={[styles.photoCaption, { color: colors.foreground }]}>{item.caption}</Text>
                <Text style={[styles.photoMeta, { color: colors.muted }]}>{item.isVideo && item.durationMs ? `${formatDuration(item.durationMs)} · ` : ""}{item.meta}</Text>
              </Pressable>
            )}
          />
        )}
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
  previewTile: { width: 92, height: 118, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  previewGlyph: { fontSize: 30 },
  composerCopy: { flex: 1, marginLeft: spacing.md, justifyContent: "space-between", gap: spacing.sm },
  captionInput: { marginBottom: 0 },
  row: { gap: 10 },
  grid: { paddingVertical: 18, paddingBottom: 30 },
  photoCard: { flex: 1, borderRadius: 17, borderWidth: 1, overflow: "hidden", marginBottom: 10 },
  photo: { width: "100%", aspectRatio: 1 },
  gridVideo: { width: "100%", height: undefined, aspectRatio: 1, borderRadius: 0, marginBottom: 0, maxWidth: "100%" },
  lockedTile: { width: "100%", aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  lockedText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  photoCaption: { fontSize: 13, lineHeight: 17, fontWeight: "800", paddingHorizontal: 10, paddingTop: 9 },
  photoMeta: { fontSize: 11, lineHeight: 15, paddingHorizontal: 10, paddingBottom: 11, paddingTop: 4 },
});