import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { Avatar, BottomSheet, FieldLabel, HamiInput, HamiTextArea, IconButton, MoodOption, Pill, PrimaryButton, SectionHeading, SheetHeader, Surface } from "@/components/hami-primitives";
import { RitualSection } from "@/components/ritual-cards";
import { SurpriseCards, UpcomingDatesCard } from "@/components/couple-date-cards";
import { getTogetherDuration, moodOptions, useHami } from "@/lib/hami-context";
import { daysUntilAnniversary, daysUntilBirthday, initialsFor } from "@/lib/utils";
import { useMomentComposer } from "@/hooks/use-moment-composer";
import { useSharedUpdates } from "@/hooks/use-shared-updates";
import { useColors } from "@/hooks/use-colors";
import { useAccount } from "@/lib/account-context";
import { plum, radius, shadows, spacing } from "@/lib/design-tokens";

function QuickAction({ icon, label, detail, onPress, tint }: { icon: string; label: string; detail: string; onPress: () => void; tint: string }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.quickAction, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }, pressed && styles.pressed]}>
      <View style={[styles.quickIcon, { backgroundColor: tint }]}><Text style={[styles.quickIconText, { color: colors.foreground }]}>{icon}</Text></View>
      <Text style={[styles.quickLabel, { color: colors.foreground }]}>{label}</Text>
      <Text style={[styles.quickDetail, { color: colors.muted }]}>{detail}</Text>
    </Pressable>
  );
}

export default function HomeScreen() {
  const colors = useColors();
  const router = useRouter();
  const { profile } = useAccount();
  const { memories, partner } = useHami();
  const { updates, createUpdate } = useSharedUpdates();
  const displayName = profile?.displayName || "your person";
  const initials = initialsFor(profile?.displayName, "YOU");
  const hasStory = partner?.relationshipType === "Partner" && Boolean(partner.relationshipStartDate);
  const duration = useMemo(() => hasStory && partner ? getTogetherDuration(partner.relationshipStartDate) : null, [hasStory, partner]);
  const anniversaryDays = hasStory && partner ? daysUntilAnniversary(partner.relationshipStartDate) : null;
  const birthdayDays = partner && partner.relationshipType !== "Partner" && partner.birthday ? daysUntilBirthday(partner.birthday) : null;
  const heroTitle = !partner ? <>Your space,{"\n"}your story.</> : partner.relationshipType === "Partner" ? <>Still choosing{"\n"}each other.</> : partner.relationshipType === "Family" ? <>Family,{"\n"}close by heart.</> : <>A friend{"\n"}worth keeping.</>;
  const heroBody = !partner
    ? "Add your partner’s name, photo, details, and start date when you’re ready."
    : hasStory
      ? `${partner.bio || "A shared story worth keeping."} Together for ${duration?.years ?? 0} years, ${duration?.months ?? 0} months, and ${duration?.days ?? 0} days.`
      : `${partner.bio || "Someone worth keeping close."}${birthdayDays === 0 ? " Their birthday is today — make it special." : birthdayDays !== null ? ` Their birthday is in ${birthdayDays} ${birthdayDays === 1 ? "day" : "days"}.` : ""}`;
  const [composerOpen, setComposerOpen] = useState(false);
  const { title, setTitle, detail, setDetail, selectedMood, setSelectedMood, saveMoment } = useMomentComposer(moodOptions[1]);

  const saveUpdate = () => saveMoment(createUpdate, () => setComposerOpen(false));

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.topBar}>
          <View style={styles.greetingCopy}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>YOUR PRIVATE HOME</Text>
            <Text style={[styles.greeting, { color: colors.foreground }]}>Good morning, {displayName}</Text>
          </View>
          <View style={styles.topActions}>
            <IconButton name="bell.fill" accessibilityLabel="Notifications" onPress={() => {}} />
            <Pressable onPress={() => router.push("/profile")} accessibilityRole="button" accessibilityLabel="Open my profile" style={({ pressed }) => pressed && styles.pressed}>
              <Avatar initials={initials} size={44} avatarUrl={profile?.avatarUrl} online />
            </Pressable>
          </View>
        </View>

        <SurpriseCards />
        <RitualSection />
        <UpcomingDatesCard />

        <View style={[styles.hero, styles.heroGap, { backgroundColor: plum.bg }]}>
          <View style={styles.heroTop}>
            <View style={styles.partnerCluster}>
              <Avatar initials={initials} size={50} avatarUrl={profile?.avatarUrl} />
              {partner ? <View style={[styles.avatarOverlap, { borderColor: plum.bg }]}><Avatar initials={initialsFor(partner.name, "")} size={50} avatarUrl={partner.avatarUrl} online /></View> : null}
            </View>
            <Pill label={partner ? "CONNECTED" : "YOUR SPACE"} color={partner ? "#4A9276" : "#775060"} />
          </View>
          <Text style={styles.heroKicker}>{partner ? `${profile?.displayName ?? "YOU"} & ${partner.name.toUpperCase()}` : "A PRIVATE HOME FOR YOU"}</Text>
          <Text style={styles.heroTitle}>{heroTitle}</Text>
          <Text style={styles.heroBody}>{heroBody}</Text>
          <View style={styles.heroFooter}>
            {partner && duration && anniversaryDays !== null ? <><View><Text style={styles.heroStat}>{duration.totalDays.toLocaleString()}</Text><Text style={styles.heroStatLabel}>days together</Text></View><View style={styles.heroDivider} /><View><Text style={styles.heroStat}>{anniversaryDays}</Text><Text style={styles.heroStatLabel}>days to anniversary</Text></View></> : partner && birthdayDays !== null ? <View><Text style={styles.heroStat}>{birthdayDays === 0 ? "Today!" : birthdayDays}</Text><Text style={styles.heroStatLabel}>{birthdayDays === 0 ? "their birthday" : birthdayDays === 1 ? "day to birthday" : "days to birthday"}</Text></View> : <View><Text style={styles.heroStat}>—</Text><Text style={styles.heroStatLabel}>{partner ? "no birthday set" : "not connected yet"}</Text></View>}
            <Pressable onPress={() => router.push(partner ? "/more" : "/partner-setup")} accessibilityRole="button" accessibilityLabel={partner ? "Open More" : "Add your person"} style={({ pressed }) => [styles.heroArrow, pressed && styles.pressed]}><Text style={styles.heroArrowText}>{partner ? "↗" : "+"}</Text></Pressable>
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeading title="A little closer today" action="Add update" onAction={() => setComposerOpen(true)} />
          <Surface style={styles.todayCard}>
            <View style={styles.todayHeader}>
              <View style={[styles.moodBubble, { backgroundColor: colors.soft }]}><Text style={[styles.moodEmoji, { color: colors.primary }]}>{updates[0]?.mood.emoji ?? "♥"}</Text></View>
              <View style={styles.todayCopy}><Text style={[styles.todayTitle, { color: colors.foreground }]}>{updates[0]?.title ?? "Share a little moment"}</Text><Text style={[styles.todayDetail, { color: colors.muted }]}>{updates[0]?.detail ?? "What made today feel like yours?"}</Text></View>
              <Text style={[styles.todayTime, { color: colors.muted }]}>{updates[0]?.time ?? "NOW"}</Text>
            </View>
            <Pressable onPress={() => router.push("/today")} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={({ pressed }) => [styles.textLink, pressed && styles.pressed]}><Text style={[styles.textLinkText, { color: colors.primary }]}>Open today’s timeline  →</Text></Pressable>
          </Surface>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeading title="Make a moment" />
          <View style={styles.quickGrid}>
            <QuickAction icon="+" label="Today" detail="Share your day" tint={colors.soft} onPress={() => setComposerOpen(true)} />
            <QuickAction icon="✦" label="Memory" detail="Keep it forever" tint={colors.lavender} onPress={() => router.push("/memories")} />
            <QuickAction icon="✉" label="Letter" detail="Write for later" tint={colors.peach} onPress={() => router.push("/more")} />
            <QuickAction icon="◍" label="Chat" detail="Talk privately" tint={colors.soft} onPress={() => router.push("/chat")} />
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeading title="Remember this" action="See all" onAction={() => router.push("/memories")} />
          <Pressable onPress={() => router.push("/memories")} style={({ pressed }) => [styles.memoryCard, shadows.card, { backgroundColor: colors.peach }, pressed && styles.pressed]}>
            <View style={[styles.memoryArt, { backgroundColor: colors.soft }]}><Text style={[styles.memoryArtGlyph, { color: colors.primary }]}>{memories[0]?.emoji ?? "✦"}</Text><View style={[styles.memoryArtLine, { backgroundColor: colors.border }]} /><View style={[styles.memoryArtDot, { backgroundColor: colors.primary }]} /></View>
            <View style={styles.memoryCopy}><Text style={[styles.memoryOverline, { color: colors.foreground }]}>ON THIS DAY · 2 YEARS AGO</Text><Text style={[styles.memoryTitle, { color: colors.foreground }]}>{memories[0]?.title ?? "A favorite day"}</Text><Text style={[styles.memoryDesc, { color: colors.foreground }]}>{memories[0]?.description ?? "Keep the moments that still feel warm."}</Text><Text style={[styles.memoryMeta, { color: colors.foreground }]}>⌖ {memories[0]?.location ?? "Somewhere special"}</Text></View>
          </Pressable>
        </View>

        <View style={[styles.quoteCard, shadows.card, { backgroundColor: colors.lavender }]}><Text style={[styles.quoteMark, { color: colors.primary }]}>“</Text><Text style={[styles.quote, { color: colors.foreground }]}>The ordinary days are the ones we’ll miss the most.</Text><Text style={[styles.quoteBy, { color: colors.foreground }]}>— a note from your shared home</Text></View>
      </ScrollView>

      <Modal visible={composerOpen} animationType="slide" transparent onRequestClose={() => setComposerOpen(false)}>
        <BottomSheet>
          <SheetHeader eyebrow="A MOMENT FROM TODAY" title="What’s happening?" onClose={() => setComposerOpen(false)} />
          <FieldLabel>Moment title</FieldLabel>
          <HamiInput value={title} onChangeText={setTitle} placeholder="Give it a name" returnKeyType="next" />
          <FieldLabel>How are you feeling?</FieldLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.moodRow}>{moodOptions.map((mood) => <MoodOption key={mood.label} label={mood.label} emoji={mood.emoji} selected={selectedMood.label === mood.label} onPress={() => setSelectedMood(mood)} style={styles.moodOption} />)}</ScrollView>
          <FieldLabel>Details</FieldLabel>
          <HamiTextArea value={detail} onChangeText={setDetail} placeholder="Add a little detail..." style={styles.composerArea} />
          <Text style={[styles.composerHelper, { color: colors.muted }]}>A sentence or two is enough — it appears in your Today timeline.</Text>
          <PrimaryButton label="Save today’s moment" icon="checkmark" onPress={saveUpdate} />
        </BottomSheet>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scrollContent: { paddingBottom: 28 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xl },
  greetingCopy: { flex: 1, paddingRight: spacing.md },
  topActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 6 },
  greeting: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.5 },
  hero: { borderRadius: radius.xxl, padding: spacing.xl, minHeight: 258, marginBottom: 2 },
  heroGap: { marginTop: spacing.lg },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.xxl },
  partnerCluster: { flexDirection: "row", alignItems: "center" },
  avatarOverlap: { marginLeft: -17, borderWidth: 3, borderRadius: 30 },
  heroKicker: { color: plum.kicker, fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 10 },
  heroTitle: { color: plum.text, fontSize: 32, lineHeight: 38, fontWeight: "800", letterSpacing: -0.8 },
  heroBody: { color: plum.body, fontSize: 13, lineHeight: 19, marginTop: spacing.md },
  heroFooter: { flexDirection: "row", alignItems: "flex-end", marginTop: spacing.xl },
  heroStat: { color: plum.text, fontSize: 20, lineHeight: 24, fontWeight: "800" },
  heroStatLabel: { color: plum.faint, fontSize: 11, lineHeight: 15, marginTop: 2 },
  heroDivider: { height: 30, width: 1, backgroundColor: plum.divider, marginHorizontal: spacing.lg, marginBottom: 1 },
  heroArrow: { width: 44, height: 44, borderRadius: 22, backgroundColor: plum.chip, alignItems: "center", justifyContent: "center", marginLeft: "auto" },
  heroArrowText: { color: plum.text, fontSize: 21 },
  sectionGap: { marginTop: spacing.xl },
  todayCard: { padding: 15 },
  todayHeader: { flexDirection: "row", alignItems: "center" },
  moodBubble: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  moodEmoji: { fontSize: 21 },
  todayCopy: { flex: 1, marginLeft: spacing.md, paddingRight: spacing.sm },
  todayTitle: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  todayDetail: { fontSize: 13, lineHeight: 18, marginTop: 3 },
  todayTime: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  textLink: { alignSelf: "flex-start", marginTop: 14 },
  textLinkText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  quickAction: { flexGrow: 1, flexBasis: "46%", minHeight: 112, padding: 14, borderRadius: 19, borderWidth: 1 },
  quickIcon: { width: 32, height: 32, borderRadius: 11, alignItems: "center", justifyContent: "center", marginBottom: 11 },
  quickIconText: { fontSize: 17, fontWeight: "800" },
  quickLabel: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  quickDetail: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  memoryCard: { borderRadius: radius.xl, padding: spacing.lg, flexDirection: "row", minHeight: 152 },
  memoryArt: { width: 104, borderRadius: 17, alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative" },
  memoryArtGlyph: { fontSize: 42, marginBottom: spacing.xs },
  memoryArtLine: { width: 53, height: 2, transform: [{ rotate: "-18deg" }] },
  memoryArtDot: { width: 7, height: 7, borderRadius: 4, position: "absolute", bottom: 23, right: 26 },
  memoryCopy: { flex: 1, paddingLeft: 15, justifyContent: "center" },
  memoryOverline: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.1, marginBottom: 7 },
  memoryTitle: { fontSize: 17, lineHeight: 22, fontWeight: "800", marginBottom: 5 },
  memoryDesc: { fontSize: 13, lineHeight: 18 },
  memoryMeta: { fontSize: 12, lineHeight: 16, marginTop: 10 },
  quoteCard: { borderRadius: radius.xl, paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, marginTop: spacing.xl },
  quoteMark: { fontSize: 36, lineHeight: 28, fontWeight: "800" },
  quote: { fontSize: 15, lineHeight: 22, fontWeight: "700", maxWidth: 280 },
  quoteBy: { fontSize: 12, lineHeight: 16, marginTop: 9 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.985 }] },
  composerArea: { minHeight: 96 },
  composerHelper: { fontSize: 12, lineHeight: 17, marginBottom: spacing.lg },
  moodRow: { gap: spacing.sm, paddingBottom: spacing.xl },
  moodOption: { minWidth: 72, minHeight: 64, paddingHorizontal: 7 },
});
