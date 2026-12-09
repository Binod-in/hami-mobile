import { useEffect, useMemo, useState } from "react";
import { FlatList, Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/lib/alert";

import { ScreenContainer } from "@/components/screen-container";
import { BottomSheet, EmptyState, FieldLabel, HamiInput, HamiTextArea, IconButton, LoadingState, Pill, PrimaryButton, ScreenTitle, SectionHeading, SheetHeader } from "@/components/hami-primitives";
import { VideoBubble, formatDuration, type VideoSource } from "@/components/video-bubble";
import { useHami, type Memory } from "@/lib/hami-context";
import { useAccount } from "@/lib/account-context";
import { decryptMedia, decryptText, encryptMedia, encryptText, HamiCryptoError, isUnlocked } from "@/lib/hami-crypto";
import { pickMediaFile, readMediaBytes, validateMediaBytes, type PickedMedia } from "@/lib/media-picker";
import { bytesToBase64 } from "@/shared/crypto";
import { useColors } from "@/hooks/use-colors";
import { plum, radius, shadows, spacing, tap } from "@/lib/design-tokens";
import { trpc } from "@/lib/trpc";

type StagedMedia = { asset: PickedMedia; mimeType: string };

type RemotePhoto = {
  id: string;
  mimeType: string;
  isVideo: boolean;
  imageUri: string | null;
  imagePending: boolean;
  video: VideoSource | null;
  locked: boolean;
};

type RemoteMemory = {
  id: string;
  title: string;
  date: string;
  location: string;
  description: string;
  emoji: string;
  locked: boolean;
  photos: RemotePhoto[];
};

type ListEntry = { kind: "local"; memory: Memory } | { kind: "remote"; memory: RemoteMemory };

function formatMemoryDate(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(safe);
}

function MemoryCard({ entry, onPress }: { entry: ListEntry; onPress: () => void }) {
  const colors = useColors();
  const memory = entry.memory;
  const photos = entry.kind === "remote" ? entry.memory.photos : [];
  const thumb = photos.find((photo) => photo.imageUri)?.imageUri ?? null;
  const emoji = entry.kind === "local" ? entry.memory.emoji : entry.memory.locked ? "◈" : "✦";
  const tone = entry.kind === "local" ? entry.memory.tone : colors.peach;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.memoryCard, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }, pressed && styles.pressed]}>
      <View style={[styles.memoryVisual, { backgroundColor: tone }]}>
        {thumb ? (
          <Image source={{ uri: thumb }} style={styles.thumb} resizeMode="cover" />
        ) : (
          <>
            <Text style={[styles.visualGlyph, { color: colors.foreground }]}>{emoji}</Text>
            <View style={[styles.visualOrbit, { borderColor: colors.foreground }]} />
          </>
        )}
        {photos.length > 0 ? (
          <View style={[styles.mediaBadge, { backgroundColor: colors.foreground }]}>
            <Text style={[styles.mediaBadgeText, { color: colors.background }]}>▦ {photos.length}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.memoryCopy}>
        <View style={styles.memoryMetaRow}>
          <Text style={[styles.memoryDate, { color: colors.primary }]}>{memory.date}</Text>
          <Text style={[styles.memoryLocation, { color: colors.muted }]}>⌖ {memory.location}</Text>
        </View>
        <Text style={[styles.memoryTitle, { color: colors.foreground }]}>{memory.title}</Text>
        <Text style={[styles.memoryDescription, { color: colors.muted }]} numberOfLines={2}>{memory.description}</Text>
        <Text style={[styles.openText, { color: colors.primary }]}>Open memory  →</Text>
      </View>
    </Pressable>
  );
}

export default function MemoriesScreen() {
  const colors = useColors();
  const { memories, addMemory } = useHami();
  const { e2eeStatus } = useAccount();
  const cryptoReady = e2eeStatus === "ready" && isUnlocked();
  const remoteQuery = trpc.memories.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const utils = trpc.useUtils();
  const createMutation = trpc.memories.create.useMutation();
  const issueMutation = trpc.memories.issuePhotoUploadUrl.useMutation();
  const attachMutation = trpc.memories.attachPhoto.useMutation();
  const [imageCache, setImageCache] = useState<Record<string, string | null>>({});
  const [composerOpen, setComposerOpen] = useState(false);
  const [detail, setDetail] = useState<ListEntry | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [staged, setStaged] = useState<StagedMedia[]>([]);
  const [saving, setSaving] = useState(false);

  const remote = useMemo<RemoteMemory[]>(() => {
    const rows = remoteQuery.data?.items ?? [];
    return rows.map((row) => {
      const photos = (row.photos ?? []).map((photo) => {
        const isVideo = photo.mimeType.startsWith("video/");
        const base = { id: String(photo.id), mimeType: photo.mimeType, isVideo };
        if (!cryptoReady) return { ...base, imageUri: null, imagePending: false, video: null, locked: true };
        if (isVideo) {
          const url = (photo as unknown as { url?: string | null }).url ?? null;
          return { ...base, imageUri: null, imagePending: false, video: url ? { url, wrappedDek: photo.wrappedDek, mimeType: photo.mimeType } : null, locked: !url };
        }
        const cached = imageCache[String(photo.id)];
        if (cached === undefined) return { ...base, imageUri: null, imagePending: true, video: null, locked: false };
        if (cached === null) return { ...base, imageUri: null, imagePending: false, video: null, locked: true };
        return { ...base, imageUri: cached, imagePending: false, video: null, locked: false };
      });
      const fallback = { id: String(row.id), date: formatMemoryDate(row.memoryDate ?? row.createdAt), emoji: "✦", photos };
      if (!cryptoReady) {
        return { ...fallback, title: "Locked memory", location: "", description: "Unlock with your recovery phrase to read this.", locked: true };
      }
      try {
        return {
          ...fallback,
          title: decryptText(null, null, "memory", row.title),
          location: row.location ? decryptText(null, null, "memory", row.location) : "Somewhere special",
          description: row.description ? decryptText(null, null, "memory", row.description) : "A moment worth keeping close.",
          locked: false,
        };
      } catch (error) {
        if (error instanceof HamiCryptoError) {
          return { ...fallback, title: "Locked memory", location: "", description: "Couldn't decrypt this memory.", locked: true };
        }
        throw error;
      }
    });
  }, [remoteQuery.data, cryptoReady, imageCache]);

  useEffect(() => {
    const rows = remoteQuery.data?.items ?? [];
    const pending: { id: string; url: string; wrappedDek: string; mimeType: string }[] = [];
    for (const row of rows) {
      for (const photo of row.photos ?? []) {
        const url = (photo as unknown as { url?: string }).url;
        if (!photo.mimeType.startsWith("video/") && url && imageCache[String(photo.id)] === undefined) {
          pending.push({ id: String(photo.id), url, wrappedDek: photo.wrappedDek, mimeType: photo.mimeType });
        }
      }
    }
    if (pending.length === 0 || !cryptoReady) return;
    let cancelled = false;
    void (async () => {
      for (const item of pending) {
        try {
          const response = await fetch(item.url);
          const buffer = await response.arrayBuffer();
          const plaintext = decryptMedia(null, null, new Uint8Array(buffer), item.wrappedDek);
          const uri = `data:${item.mimeType};base64,${bytesToBase64(plaintext)}`;
          if (!cancelled) setImageCache((current) => ({ ...current, [item.id]: uri }));
        } catch {
          if (!cancelled) setImageCache((current) => ({ ...current, [item.id]: null }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteQuery.data, cryptoReady]);

  const entries = useMemo<ListEntry[]>(() => [
    ...remote.map((memory) => ({ kind: "remote" as const, memory })),
    ...memories.map((memory) => ({ kind: "local" as const, memory })),
  ], [remote, memories]);

  const attachMedia = async () => {
    if (!cryptoReady) {
      showAlert("Unlock to attach media", "Unlock with your recovery phrase before adding photos or videos.");
      return;
    }
    const picked = await pickMediaFile();
    if (!picked) return;
    try {
      const validated = validateMediaBytes(await readMediaBytes(picked.uri), picked.mediaType === "video" ? "video" : "photo");
      setStaged((current) => [...current, { asset: picked, mimeType: validated.mimeType }]);
    } catch (error) {
      showAlert("Not attached", error instanceof Error ? error.message : "That file could not be read.");
    }
  };

  const removeStaged = (index: number) => setStaged((current) => current.filter((_, slot) => slot !== index));

  const resetComposer = () => {
    setTitle(""); setDescription(""); setLocation(""); setStaged([]);
  };

  const saveMemory = async () => {
    if (!title.trim() || saving) return;
    if (staged.length === 0) {
      addMemory({ title: title.trim(), date: formatMemoryDate(new Date()), location: location.trim() || "Somewhere special", description: description.trim() || "A moment worth keeping close.", emoji: "✦", tone: "#EEE3ED" });
      resetComposer(); setComposerOpen(false);
      return;
    }
    if (!cryptoReady) {
      showAlert("Unlock to save media", "Unlock with your recovery phrase before saving photos or videos.");
      return;
    }
    setSaving(true);
    try {
      const created = await createMutation.mutateAsync({
        title: encryptText(null, null, "memory", title.trim()),
        memoryDate: new Date().toISOString().slice(0, 10),
        location: location.trim() ? encryptText(null, null, "memory", location.trim()) : null,
        description: description.trim() ? encryptText(null, null, "memory", description.trim()) : null,
        connectionId: null,
      });
      for (const item of staged) {
        const validated = validateMediaBytes(await readMediaBytes(item.asset.uri), item.asset.mediaType === "video" ? "video" : "photo");
        const encrypted = encryptMedia(null, null, validated.bytes);
        const issued = await issueMutation.mutateAsync({ memoryId: created.id, mimeType: validated.mimeType, byteSize: encrypted.ciphertext.byteLength });
        const put = await fetch(issued.url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: encrypted.ciphertext as unknown as BodyInit });
        if (!put.ok) throw new Error("upload failed");
        await attachMutation.mutateAsync({
          memoryId: created.id,
          storageKey: issued.key,
          mimeType: validated.mimeType,
          wrappedDek: encrypted.wrappedDek,
          width: item.asset.width || undefined,
          height: item.asset.height || undefined,
        });
      }
      await utils.memories.list.invalidate();
      resetComposer(); setComposerOpen(false);
    } catch (error) {
      const message = (error as { message?: string })?.message;
      showAlert("Memory not saved", typeof message === "string" && message.length > 0 ? message : "Please try again when you have a stable connection.");
    } finally {
      setSaving(false);
    }
  };

  const detailPhotos = detail?.kind === "remote" ? detail.memory.photos : [];
  const detailEmoji = detail?.kind === "local" ? detail.memory.emoji : detail?.memory.locked ? "◈" : "✦";

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "left", "right"]}>
      <FlatList
        data={entries}
        keyExtractor={(item) => `${item.kind}-${item.memory.id}`}
        renderItem={({ item }) => <MemoryCard entry={item} onPress={() => setDetail(item)} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={<>
          <ScreenTitle eyebrow="YOUR MEMORY VAULT" title="Memories" subtitle="The days worth keeping close" right={<IconButton name="plus" accessibilityLabel="Add memory" onPress={() => setComposerOpen(true)} />} />
          <Pressable onPress={() => entries[0] && setDetail(entries[0])} style={({ pressed }) => [styles.onThisDay, pressed && styles.pressed]}>
            <View style={styles.onThisDayArt}><Text style={styles.onThisDayGlyph}>✦</Text><View style={styles.onThisDayRing} /></View>
            <View style={styles.onThisDayCopy}>
              <Text style={styles.onThisDayLabel}>ON THIS DAY</Text>
              <Text style={styles.onThisDayTitle}>A favorite day, revisited</Text>
              <Text style={styles.onThisDayText}>Two years ago, you made a memory that still feels warm.</Text>
            </View>
            <Text style={styles.onThisDayArrow}>↗</Text>
          </Pressable>
          <View style={styles.section}><SectionHeading title={`${entries.length} ${entries.length === 1 ? "memory" : "memories"}`} action="Albums" onAction={() => {}} /></View>
        </>}
        ListEmptyComponent={remoteQuery.isLoading ? <LoadingState label="Loading your memories…" /> : <EmptyState glyph="✦" title="No memories yet" body="Keep your first day worth remembering — a title, a date, and a feeling is enough." />}
        ListFooterComponent={
          <Pressable onPress={() => setComposerOpen(true)} style={({ pressed }) => [styles.addMemoryRow, { borderColor: colors.border }, pressed && styles.pressed]}>
            <Text style={[styles.addMemoryPlus, { color: colors.primary }]}>＋</Text>
            <View><Text style={[styles.addMemoryTitle, { color: colors.foreground }]}>Keep a new memory</Text><Text style={[styles.addMemoryText, { color: colors.muted }]}>A title, a date, and a feeling is enough.</Text></View>
          </Pressable>
        }
      />

      <Modal visible={Boolean(detail)} animationType="slide" transparent onRequestClose={() => setDetail(null)}>
        <BottomSheet>
          {detail && detailPhotos.length > 0 ? (
            <View style={styles.detailMedia}>
              {detailPhotos.map((photo) => photo.isVideo ? (
                photo.video ? (
                  <VideoBubble key={photo.id} cacheId={`mem-${photo.id}`} durationMs={null} source={photo.video} connId={null} peerKey={null} style={styles.detailVideo} />
                ) : (
                  <View key={photo.id} style={[styles.lockedTile, { backgroundColor: colors.soft }]}><Text style={[styles.lockedText, { color: colors.muted }]}>Locked</Text></View>
                )
              ) : photo.imageUri ? (
                <Image key={photo.id} source={{ uri: photo.imageUri }} style={styles.detailPhoto} resizeMode="cover" />
              ) : (
                <View key={photo.id} style={[styles.lockedTile, { backgroundColor: colors.soft }]}>
                  <Text style={[styles.lockedText, { color: colors.muted }]}>{photo.imagePending ? "Loading…" : "Locked"}</Text>
                </View>
              ))}
            </View>
          ) : (
            <View style={[styles.detailVisual, { backgroundColor: colors.peach }]}><Text style={[styles.detailGlyph, { color: colors.primary }]}>{detailEmoji}</Text></View>
          )}
          <View style={styles.detailHeader}>
            <View style={{ flex: 1 }}><Text style={[styles.detailTitle, { color: colors.foreground }]}>{detail?.memory.title}</Text><Text style={[styles.detailMeta, { color: colors.muted }]}>{detail?.memory.date}{detail?.memory.location ? ` · ${detail.memory.location}` : ""}</Text></View>
            <IconButton name="xmark" accessibilityLabel="Close memory" onPress={() => setDetail(null)} />
          </View>
          <Pill label="Private memory" />
          <Text style={[styles.detailBody, { color: colors.foreground }]}>{detail?.memory.description}</Text>
          <Text style={[styles.detailFooter, { color: colors.muted }]}>Only you two can read this.</Text>
        </BottomSheet>
      </Modal>

      <Modal visible={composerOpen} animationType="slide" transparent onRequestClose={() => setComposerOpen(false)}>
        <BottomSheet>
          <SheetHeader eyebrow="PRESERVE A MOMENT" title="New memory" onClose={() => setComposerOpen(false)} />
          <FieldLabel>Title</FieldLabel>
          <HamiInput value={title} onChangeText={setTitle} placeholder="Give it a title" returnKeyType="next" />
          <FieldLabel>Location</FieldLabel>
          <HamiInput value={location} onChangeText={setLocation} placeholder="Where was it? (optional)" />
          <FieldLabel>What do you want to remember?</FieldLabel>
          <HamiTextArea value={description} onChangeText={setDescription} placeholder="The little details worth keeping..." style={styles.composerArea} />
          <Text style={[styles.composerHelper, { color: colors.muted }]}>Photos and videos are encrypted on your phone before upload.</Text>
          <FieldLabel>Photos & videos</FieldLabel>
          {staged.length > 0 ? (
            <View style={styles.stagedGrid}>
              {staged.map((item, index) => (
                <View key={`${item.asset.uri}-${index}`} style={styles.stagedCell}>
                  {item.asset.mediaType === "video" ? (
                    <View style={[styles.stagedVideo, { backgroundColor: colors.soft }]}>
                      <Text style={[styles.stagedPlay, { color: colors.primary }]}>▶</Text>
                      {item.asset.durationMs ? <Text style={[styles.stagedDuration, { color: colors.muted }]}>{formatDuration(item.asset.durationMs)}</Text> : null}
                    </View>
                  ) : (
                    <Image source={{ uri: item.asset.uri }} style={styles.stagedThumb} />
                  )}
                  <Pressable onPress={() => removeStaged(index)} accessibilityRole="button" accessibilityLabel="Remove attachment" style={[styles.stagedRemove, { backgroundColor: colors.foreground }]}>
                    <Text style={[styles.stagedRemoveText, { color: colors.background }]}>×</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          <Pressable onPress={attachMedia} accessibilityRole="button" accessibilityLabel="Attach photos or videos" style={({ pressed }) => [styles.attachRow, { borderColor: colors.border }, pressed && styles.pressed]}>
            <Text style={[styles.attachPlus, { color: colors.primary }]}>＋</Text>
            <View><Text style={[styles.attachTitle, { color: colors.foreground }]}>Attach photos or videos</Text><Text style={[styles.attachText, { color: colors.muted }]}>Photos up to 10 MB · videos up to 100 MB</Text></View>
          </Pressable>
          <PrimaryButton label={saving ? "Saving…" : "Save memory"} icon="bookmark.fill" onPress={saveMemory} />
        </BottomSheet>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxxl },
  onThisDay: { borderRadius: 23, backgroundColor: plum.bg, minHeight: 140, padding: 15, flexDirection: "row", alignItems: "center", marginBottom: spacing.xl },
  onThisDayArt: { width: 100, height: 108, borderRadius: 17, backgroundColor: plum.soft, alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative" },
  onThisDayGlyph: { color: plum.glyph, fontSize: 42 },
  onThisDayRing: { position: "absolute", width: 80, height: 80, borderWidth: 1, borderColor: plum.ring, borderRadius: 40, transform: [{ rotate: "35deg" }] },
  onThisDayCopy: { flex: 1, paddingLeft: 14, paddingRight: 6 },
  onThisDayLabel: { color: plum.kicker, fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.4, marginBottom: 7 },
  onThisDayTitle: { color: plum.text, fontSize: 16, lineHeight: 21, fontWeight: "800" },
  onThisDayText: { color: plum.body, fontSize: 12, lineHeight: 17, marginTop: 6 },
  onThisDayArrow: { color: plum.kicker, fontSize: 20 },
  section: { marginBottom: 2 },
  memoryCard: { borderWidth: 1, borderRadius: radius.xl, padding: spacing.md, flexDirection: "row", marginBottom: 11 },
  memoryVisual: { width: 94, minHeight: 118, borderRadius: 15, alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative" },
  thumb: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
  mediaBadge: { position: "absolute", bottom: 6, right: 6, borderRadius: radius.full, paddingHorizontal: 8, paddingVertical: 3 },
  mediaBadgeText: { fontSize: 11, lineHeight: 14, fontWeight: "800" },
  visualGlyph: { fontSize: 38, opacity: 0.85 },
  visualOrbit: { position: "absolute", width: 70, height: 40, borderRadius: 40, borderWidth: 1, opacity: 0.3, transform: [{ rotate: "-28deg" }] },
  memoryCopy: { flex: 1, paddingLeft: 13, paddingVertical: 3 },
  memoryMetaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  memoryDate: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  memoryLocation: { fontSize: 11, lineHeight: 15 },
  memoryTitle: { fontSize: 16, lineHeight: 21, fontWeight: "800", marginTop: 10 },
  memoryDescription: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  openText: { fontSize: 12, lineHeight: 16, fontWeight: "800", marginTop: 10 },
  addMemoryRow: { borderWidth: 1, borderStyle: "dashed", borderRadius: 19, padding: 15, flexDirection: "row", alignItems: "center", marginTop: 7, minHeight: tap.min + 24 },
  addMemoryPlus: { fontSize: 26, marginRight: spacing.md },
  addMemoryTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  addMemoryText: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.985 }] },
  composerArea: { marginBottom: 7 },
  composerHelper: { fontSize: 12, lineHeight: 17, marginBottom: spacing.sm },
  stagedGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  stagedCell: { width: 84, height: 84, borderRadius: radius.md, overflow: "hidden", position: "relative" },
  stagedThumb: { width: "100%", height: "100%" },
  stagedVideo: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
  stagedPlay: { fontSize: 24 },
  stagedDuration: { fontSize: 11, lineHeight: 14, fontWeight: "700", marginTop: 4 },
  stagedRemove: { position: "absolute", top: 4, right: 4, width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stagedRemoveText: { fontSize: 15, lineHeight: 17, fontWeight: "800" },
  attachRow: { borderWidth: 1, borderStyle: "dashed", borderRadius: 19, padding: 15, flexDirection: "row", alignItems: "center", marginBottom: spacing.lg, minHeight: tap.min + 24 },
  attachPlus: { fontSize: 26, marginRight: spacing.md },
  attachTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  attachText: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  detailMedia: { gap: spacing.sm, marginBottom: 17 },
  detailPhoto: { width: "100%", height: 220, borderRadius: radius.lg },
  detailVideo: { width: "100%", height: 220, maxWidth: "100%", borderRadius: radius.lg, marginBottom: 0 },
  lockedTile: { width: "100%", height: 140, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  lockedText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  detailVisual: { height: 160, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", marginBottom: 17 },
  detailGlyph: { fontSize: 69 },
  detailHeader: { flexDirection: "row", alignItems: "flex-start", marginBottom: spacing.md },
  detailTitle: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4 },
  detailMeta: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  detailBody: { fontSize: 15, lineHeight: 23, marginTop: spacing.xl },
  detailFooter: { fontSize: 12, lineHeight: 16, marginTop: spacing.xl },
});
