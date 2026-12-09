import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { Avatar, BottomSheet, EmptyState, FieldLabel, HamiInput, HamiTextArea, IconButton, LoadingState, MoodOption, PrimaryButton, ScreenTitle, SectionHeading, SheetHeader, Surface } from "@/components/hami-primitives";
import { useRouter } from "expo-router";
import { SurpriseCards } from "@/components/couple-date-cards";
import { moodOptions } from "@/lib/hami-context";
import { useLocale } from "@/hooks/use-locale";
import { useMomentComposer } from "@/hooks/use-moment-composer";
import { useRitual } from "@/hooks/use-ritual";
import { useSharedUpdates, type SharedUpdate } from "@/hooks/use-shared-updates";
import { useColors } from "@/hooks/use-colors";
import { radius, shadows, spacing, tap } from "@/lib/design-tokens";

function TimelineItem({ item, isLast, peerName }: { item: SharedUpdate; isLast: boolean; peerName: string }) {
  const colors = useColors();
  const visibility = !item.shared ? "Only you can see this" : item.mine ? "Posted by you · Private to your shared home" : `Posted by ${peerName}`;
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
        {item.detail ? <Text style={[styles.itemDetail, { color: colors.muted }]}>{item.detail}</Text> : null}
        <Text style={[styles.visibility, { color: colors.muted }]}>{visibility}</Text>
      </Surface>
    </View>
  );
}

function RitualTodaySection() {
  const colors = useColors();
  const router = useRouter();
  const { locale } = useLocale();
  const { question, history, peerName } = useRitual();
  if (!question.connected) return null;
  const text = locale === "ne" ? question.textNe : question.textEn;
  const pastPairs = history.filter((item) => item.revealed);
  const dayLabel = (dayStart: Date) => new Date(dayStart).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <View style={styles.ritualSection}>
      <SectionHeading title="Daily questions" />
      {question.revealed ? (
        <Surface style={styles.qaCard}>
          <Text style={[styles.qaDate, { color: colors.primary }]}>TODAY · REVEALED</Text>
          <Text style={[styles.qaQuestion, { color: colors.foreground }]}>{text}</Text>
          <View style={styles.qaAnswers}>
            <View style={[styles.qaAnswer, { backgroundColor: colors.soft }]}>
              <Text style={[styles.qaWho, { color: colors.primary }]}>YOU</Text>
              <Text style={[styles.qaText, { color: colors.foreground }]}>{question.myAnswer}</Text>
            </View>
            <View style={[styles.qaAnswer, { backgroundColor: colors.soft }]}>
              <Text style={[styles.qaWho, { color: colors.primary }]}>{peerName.toUpperCase()}</Text>
              <Text style={[styles.qaText, { color: colors.foreground }]}>{question.partnerAnswer}</Text>
            </View>
          </View>
        </Surface>
      ) : question.myAnswer ? (
        <Surface style={styles.qaCard}>
          <Text style={[styles.qaDate, { color: colors.primary }]}>TODAY · WAITING</Text>
          <Text style={[styles.qaQuestion, { color: colors.foreground }]}>{text}</Text>
          <Text style={[styles.qaWaiting, { color: colors.muted }]}>You answered. {peerName}&apos;s answer appears here once they answer too.</Text>
        </Surface>
      ) : (
        <Surface style={styles.qaCard}>
          <Text style={[styles.qaDate, { color: colors.primary }]}>TODAY · UNANSWERED</Text>
          <Text style={[styles.qaQuestion, { color: colors.foreground }]}>{text}</Text>
          <Pressable onPress={() => router.push("/")} style={[styles.qaCta, { borderColor: colors.primary }]}>
            <Text style={[styles.qaCtaText, { color: colors.primary }]}>Answer on Home</Text>
          </Pressable>
        </Surface>
      )}
      {pastPairs.map((item) => (
        <Surface key={item.dayStart.toString()} style={styles.qaCard}>
          <Text style={[styles.qaDate, { color: colors.primary }]}>{dayLabel(item.dayStart).toUpperCase()} · REVEALED</Text>
          <Text style={[styles.qaQuestion, { color: colors.foreground }]}>{locale === "ne" ? item.textNe : item.textEn}</Text>
          <View style={styles.qaAnswers}>
            <View style={[styles.qaAnswer, { backgroundColor: colors.soft }]}>
              <Text style={[styles.qaWho, { color: colors.primary }]}>YOU</Text>
              <Text style={[styles.qaText, { color: colors.foreground }]}>{item.myAnswer}</Text>
            </View>
            <View style={[styles.qaAnswer, { backgroundColor: colors.soft }]}>
              <Text style={[styles.qaWho, { color: colors.primary }]}>{peerName.toUpperCase()}</Text>
              <Text style={[styles.qaText, { color: colors.foreground }]}>{item.partnerAnswer}</Text>
            </View>
          </View>
        </Surface>
      ))}
    </View>
  );
}

export default function TodayScreen() {
  const colors = useColors();
  const { updates, loading, peerName, createUpdate } = useSharedUpdates();
  const [composerOpen, setComposerOpen] = useState(false);
  const { title, setTitle, detail, setDetail, selectedMood, setSelectedMood, saveMoment } = useMomentComposer();
  const today = useMemo(() => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date()), []);

  const saveUpdate = () => saveMoment(createUpdate, () => setComposerOpen(false));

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
          <SurpriseCards />
          <RitualTodaySection />
          <View style={styles.sectionTop}>
            <SectionHeading title="Your moments" action="How it works" onAction={() => {}} />
            <Pressable onPress={() => setComposerOpen(true)} style={({ pressed }) => [styles.addButton, { borderColor: colors.primary }, pressed && styles.pressed]}>
              <Text style={[styles.addButtonText, { color: colors.primary }]}>＋ Add moment</Text>
            </Pressable>
          </View>
        </>}
        renderItem={({ item, index }) => <TimelineItem item={item} isLast={index === updates.length - 1} peerName={peerName} />}
        ListEmptyComponent={loading ? <LoadingState label="Loading today's moments…" /> : <EmptyState glyph="☺" title="No moments yet" body="Small moments are worth keeping. Share one whenever it feels right." />}
        ListFooterComponent={updates.length > 0 ? <Surface style={styles.footerNote}><Text style={[styles.footerTitle, { color: colors.foreground }]}>A gentle reminder</Text><Text style={[styles.footerText, { color: colors.muted }]}>Small moments are worth keeping. Share one whenever it feels right.</Text></Surface> : <View style={styles.emptySpacer} />}
      />

      <Modal visible={composerOpen} animationType="slide" transparent onRequestClose={() => setComposerOpen(false)}>
        <BottomSheet>
          <SheetHeader eyebrow="ADD TO TODAY" title="A small moment" onClose={() => setComposerOpen(false)} />
          <FieldLabel>Moment title</FieldLabel>
          <HamiInput value={title} onChangeText={setTitle} placeholder="What happened?" returnKeyType="next" />
          <FieldLabel>Your mood</FieldLabel>
          <View style={styles.moodGrid}>
            {moodOptions.map((mood) => <MoodOption key={mood.label} label={mood.label} emoji={mood.emoji} selected={selectedMood.label === mood.label} onPress={() => setSelectedMood(mood)} style={styles.moodOption} emojiStyle={styles.moodEmoji} />)}
          </View>
          <FieldLabel>Details</FieldLabel>
          <HamiTextArea value={detail} onChangeText={setDetail} placeholder="Add a little detail (optional)" style={styles.composerArea} />
          <Text style={[styles.composerHelper, { color: colors.muted }]}>A sentence or two is enough — it appears in your timeline below.</Text>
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
  ritualSection: { marginBottom: spacing.xl },
  qaCard: { padding: spacing.lg, marginBottom: 10 },
  qaDate: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.4, marginBottom: spacing.sm },
  qaQuestion: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  qaAnswers: { gap: spacing.sm, marginTop: spacing.md },
  qaAnswer: { borderRadius: radius.md, padding: spacing.md },
  qaWho: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.2, marginBottom: 4 },
  qaText: { fontSize: 14, lineHeight: 20 },
  qaWaiting: { fontSize: 13, lineHeight: 19, marginTop: spacing.md },
  qaCta: { borderWidth: 1, borderRadius: 14, minHeight: tap.min, alignItems: "center", justifyContent: "center", marginTop: spacing.lg },
  qaCtaText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  footerTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  footerText: { fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  pressed: { opacity: 0.7, transform: [{ scale: 0.98 }] },
  composerArea: { minHeight: 96 },
  composerHelper: { fontSize: 12, lineHeight: 17, marginBottom: spacing.lg },
  moodGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.xl },
  moodOption: { flexGrow: 1, flexBasis: "30%", minHeight: 60 },
  moodEmoji: { fontSize: 19, marginBottom: 3 },
});
