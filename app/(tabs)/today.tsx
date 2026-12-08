import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { Avatar, BottomSheet, EmptyState, FieldLabel, HamiInput, HamiTextArea, IconButton, MoodOption, PrimaryButton, ScreenTitle, SectionHeading, SheetHeader, Surface } from "@/components/hami-primitives";
import { moodOptions, useHami, type DailyUpdate } from "@/lib/hami-context";
import { useMomentComposer } from "@/hooks/use-moment-composer";
import { useColors } from "@/hooks/use-colors";
import { radius, shadows, spacing, tap } from "@/lib/design-tokens";

function TimelineItem({ item, isLast }: { item: DailyUpdate; isLast: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.timelineRow}>
      <View style={styles.timelineRail}>
        <View style={[styles.timelineDot, { backgroundColor: item.mood.tone, borderColor: colors.background }]} />
        {!isLast ? <View style={[styles.timelineLine, { backgroundColor: colors.border }]} /> : null}
      </View>
      <Surface style={styles.timelineCard}>
        <View style={styles.timelineTop}>
          <Text style={[styles.time, { color: colors.primary }]}>{item.time}</Text>
          <View style={[styles.moodTag, { backgroundColor: `${item.mood.tone}26` }]}>
            <Text style={[styles.moodTagText, { color: colors.foreground }]}>{item.mood.emoji} {item.mood.label}</Text>
          </View>
        </View>
        <Text style={[styles.itemTitle, { color: colors.foreground }]}>{item.title}</Text>
        <Text style={[styles.itemDetail, { color: colors.muted }]}>{item.detail}</Text>
        <Text style={[styles.visibility, { color: colors.muted }]}>Private to your shared home</Text>
      </Surface>
    </View>
  );
}

export default function TodayScreen() {
  const colors = useColors();
  const { updates, addUpdate } = useHami();
  const [composerOpen, setComposerOpen] = useState(false);
  const { title, setTitle, detail, setDetail, selectedMood, setSelectedMood, saveMoment } = useMomentComposer();
  const today = useMemo(() => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date()), []);

  const saveUpdate = () => saveMoment(addUpdate, () => setComposerOpen(false));

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "left", "right"]}>
      <FlatList
        data={updates}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={<>
          <ScreenTitle eyebrow="PRIVATE DAILY TIMELINE" title="Today" subtitle={today} right={<IconButton name="ellipsis" accessibilityLabel="Today options" onPress={() => {}} />} />
          <View style={[styles.statusCard, shadows.card, { backgroundColor: colors.soft }]}>
            <View style={styles.statusLeft}>
              <Avatar initials="SP" size={44} online />
              <View style={styles.statusCopy}>
                <Text style={[styles.statusName, { color: colors.foreground }]}>Your person is feeling loved</Text>
                <Text style={[styles.statusNote, { color: colors.foreground }]}>Their last update was 18 minutes ago</Text>
              </View>
            </View>
            <Text style={[styles.statusEmoji, { color: colors.primary }]}>♥</Text>
          </View>
          <View style={styles.sectionTop}>
            <SectionHeading title="Your moments" action="How it works" onAction={() => {}} />
            <Pressable onPress={() => setComposerOpen(true)} style={({ pressed }) => [styles.addButton, { borderColor: colors.primary }, pressed && styles.pressed]}>
              <Text style={[styles.addButtonText, { color: colors.primary }]}>＋ Add moment</Text>
            </Pressable>
          </View>
        </>}
        renderItem={({ item, index }) => <TimelineItem item={item} isLast={index === updates.length - 1} />}
        ListEmptyComponent={<EmptyState glyph="☺" title="No moments yet" body="Small moments are worth keeping. Share one whenever it feels right." />}
        ListFooterComponent={updates.length > 0 ? <Surface style={styles.footerNote}><Text style={[styles.footerTitle, { color: colors.foreground }]}>A gentle reminder</Text><Text style={[styles.footerText, { color: colors.muted }]}>Small moments are worth keeping. Share one whenever it feels right.</Text></Surface> : <View style={styles.emptySpacer} />}
      />

      <Modal visible={composerOpen} animationType="slide" transparent onRequestClose={() => setComposerOpen(false)}>
        <BottomSheet>
          <SheetHeader eyebrow="ADD TO TODAY" title="A small moment" onClose={() => setComposerOpen(false)} />
          <HamiInput value={title} onChangeText={setTitle} placeholder="What happened?" returnKeyType="next" />
          <HamiTextArea value={detail} onChangeText={setDetail} placeholder="Add a little detail (optional)" style={styles.composerArea} />
          <FieldLabel>Your mood</FieldLabel>
          <View style={styles.moodGrid}>
            {moodOptions.map((mood) => <MoodOption key={mood.label} label={mood.label} emoji={mood.emoji} selected={selectedMood.label === mood.label} onPress={() => setSelectedMood(mood)} style={styles.moodOption} emojiStyle={styles.moodEmoji} />)}
          </View>
          <PrimaryButton label="Save moment" icon="checkmark" onPress={saveUpdate} />
        </BottomSheet>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxxl },
  statusCard: { borderRadius: radius.xl, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xxl },
  statusLeft: { flexDirection: "row", alignItems: "center", flex: 1 },
  statusCopy: { marginLeft: 11, flex: 1 },
  statusName: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  statusNote: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  statusEmoji: { fontSize: 26, marginRight: spacing.xs, marginLeft: spacing.sm },
  sectionTop: { marginBottom: 11 },
  addButton: { borderWidth: 1, borderRadius: 14, minHeight: tap.min, alignItems: "center", justifyContent: "center", marginTop: -4, marginBottom: spacing.sm },
  addButtonText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  timelineRow: { flexDirection: "row", minHeight: 144 },
  timelineRail: { width: 24, alignItems: "center" },
  timelineDot: { width: 12, height: 12, borderWidth: 3, borderRadius: 6, zIndex: 2, marginTop: 18 },
  timelineLine: { width: 1, flex: 1, marginTop: -1 },
  timelineCard: { flex: 1, marginLeft: spacing.sm, marginBottom: spacing.md, padding: spacing.lg, borderRadius: 19 },
  timelineTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 9 },
  time: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  moodTag: { paddingHorizontal: spacing.sm, paddingVertical: 5, borderRadius: radius.full },
  moodTagText: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  itemTitle: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  itemDetail: { fontSize: 13, lineHeight: 19, marginTop: 5 },
  visibility: { fontSize: 11, lineHeight: 15, marginTop: 13 },
  footerNote: { padding: spacing.lg, marginTop: 10 },
  emptySpacer: { height: spacing.lg },
  footerTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  footerText: { fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  pressed: { opacity: 0.7, transform: [{ scale: 0.98 }] },
  composerArea: { minHeight: 96 },
  moodGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: 19 },
  moodOption: { flexGrow: 1, flexBasis: "30%", minHeight: 60 },
  moodEmoji: { fontSize: 19, marginBottom: 3 },
});
