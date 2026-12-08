import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { BottomSheet, EmptyState, HamiInput, HamiTextArea, IconButton, Pill, PrimaryButton, ScreenTitle, SectionHeading, SheetHeader } from "@/components/hami-primitives";
import { useHami, type Memory } from "@/lib/hami-context";
import { useColors } from "@/hooks/use-colors";
import { plum, radius, shadows, spacing, tap } from "@/lib/design-tokens";

function MemoryCard({ item, onPress }: { item: Memory; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.memoryCard, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }, pressed && styles.pressed]}>
      <View style={[styles.memoryVisual, { backgroundColor: item.tone }]}>
        <Text style={[styles.visualGlyph, { color: colors.foreground }]}>{item.emoji}</Text>
        <View style={[styles.visualOrbit, { borderColor: colors.foreground }]} />
      </View>
      <View style={styles.memoryCopy}>
        <View style={styles.memoryMetaRow}>
          <Text style={[styles.memoryDate, { color: colors.primary }]}>{item.date}</Text>
          <Text style={[styles.memoryLocation, { color: colors.muted }]}>⌖ {item.location}</Text>
        </View>
        <Text style={[styles.memoryTitle, { color: colors.foreground }]}>{item.title}</Text>
        <Text style={[styles.memoryDescription, { color: colors.muted }]} numberOfLines={2}>{item.description}</Text>
        <Text style={[styles.openText, { color: colors.primary }]}>Open memory  →</Text>
      </View>
    </Pressable>
  );
}

export default function MemoriesScreen() {
  const colors = useColors();
  const { memories, addMemory } = useHami();
  const [composerOpen, setComposerOpen] = useState(false);
  const [detail, setDetail] = useState<Memory | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");

  const saveMemory = () => {
    if (!title.trim()) return;
    addMemory({ title: title.trim(), date: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(new Date()), location: location.trim() || "Somewhere special", description: description.trim() || "A moment worth keeping close.", emoji: "✦", tone: "#EEE3ED" });
    setTitle(""); setDescription(""); setLocation(""); setComposerOpen(false);
  };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "left", "right"]}>
      <FlatList
        data={memories}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <MemoryCard item={item} onPress={() => setDetail(item)} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={<>
          <ScreenTitle eyebrow="YOUR MEMORY VAULT" title="Memories" subtitle="The days worth keeping close" right={<IconButton name="plus" accessibilityLabel="Add memory" onPress={() => setComposerOpen(true)} />} />
          <Pressable onPress={() => memories[0] && setDetail(memories[0])} style={({ pressed }) => [styles.onThisDay, pressed && styles.pressed]}>
            <View style={styles.onThisDayArt}><Text style={styles.onThisDayGlyph}>✦</Text><View style={styles.onThisDayRing} /></View>
            <View style={styles.onThisDayCopy}>
              <Text style={styles.onThisDayLabel}>ON THIS DAY</Text>
              <Text style={styles.onThisDayTitle}>A favorite day, revisited</Text>
              <Text style={styles.onThisDayText}>Two years ago, you made a memory that still feels warm.</Text>
            </View>
            <Text style={styles.onThisDayArrow}>↗</Text>
          </Pressable>
          <View style={styles.section}><SectionHeading title={`${memories.length} memories`} action="Albums" onAction={() => {}} /></View>
        </>}
        ListEmptyComponent={<EmptyState glyph="✦" title="No memories yet" body="Keep your first day worth remembering — a title, a date, and a feeling is enough." />}
        ListFooterComponent={
          <Pressable onPress={() => setComposerOpen(true)} style={({ pressed }) => [styles.addMemoryRow, { borderColor: colors.border }, pressed && styles.pressed]}>
            <Text style={[styles.addMemoryPlus, { color: colors.primary }]}>＋</Text>
            <View><Text style={[styles.addMemoryTitle, { color: colors.foreground }]}>Keep a new memory</Text><Text style={[styles.addMemoryText, { color: colors.muted }]}>A title, a date, and a feeling is enough.</Text></View>
          </Pressable>
        }
      />

      <Modal visible={Boolean(detail)} animationType="slide" transparent onRequestClose={() => setDetail(null)}>
        <BottomSheet>
          <View style={[styles.detailVisual, { backgroundColor: colors.peach }]}><Text style={[styles.detailGlyph, { color: colors.primary }]}>{detail?.emoji}</Text></View>
          <View style={styles.detailHeader}>
            <View style={{ flex: 1 }}><Text style={[styles.detailTitle, { color: colors.foreground }]}>{detail?.title}</Text><Text style={[styles.detailMeta, { color: colors.muted }]}>{detail?.date} · {detail?.location}</Text></View>
            <IconButton name="xmark" accessibilityLabel="Close memory" onPress={() => setDetail(null)} />
          </View>
          <Pill label="Private memory" />
          <Text style={[styles.detailBody, { color: colors.foreground }]}>{detail?.description}</Text>
          <Text style={[styles.detailFooter, { color: colors.muted }]}>Only you two can read this.</Text>
        </BottomSheet>
      </Modal>

      <Modal visible={composerOpen} animationType="slide" transparent onRequestClose={() => setComposerOpen(false)}>
        <BottomSheet>
          <SheetHeader eyebrow="PRESERVE A MOMENT" title="New memory" onClose={() => setComposerOpen(false)} />
          <HamiInput value={title} onChangeText={setTitle} placeholder="Give it a title" />
          <HamiInput value={location} onChangeText={setLocation} placeholder="Where was it? (optional)" />
          <HamiTextArea value={description} onChangeText={setDescription} placeholder="What do you want to remember?" style={styles.composerArea} />
          <PrimaryButton label="Save memory" icon="bookmark.fill" onPress={saveMemory} />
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
  detailVisual: { height: 160, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", marginBottom: 17 },
  detailGlyph: { fontSize: 69 },
  detailHeader: { flexDirection: "row", alignItems: "flex-start", marginBottom: spacing.md },
  detailTitle: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4 },
  detailMeta: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  detailBody: { fontSize: 15, lineHeight: 23, marginTop: spacing.xl },
  detailFooter: { fontSize: 12, lineHeight: 16, marginTop: spacing.xl },
});
