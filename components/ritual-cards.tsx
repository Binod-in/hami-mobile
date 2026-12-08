import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { BottomSheet, FieldLabel, HamiInput, HamiTextArea, Pill, PrimaryButton, SheetHeader, Surface } from "@/components/hami-primitives";
import { useColors } from "@/hooks/use-colors";
import { useLocale } from "@/hooks/use-locale";
import { timeInTimezone, useNow } from "@/hooks/use-now";
import { useRitual } from "@/hooks/use-ritual";
import { useCityWeather } from "@/lib/weather";
import { radius, shadows, spacing } from "@/lib/design-tokens";

const categoryLabels: Record<string, string> = {
  fun: "Fun",
  deep: "Deep",
  future: "Future dreams",
  memories: "Memories",
  gratitude: "Gratitude",
  distance: "Long distance",
};

function daysUntil(dateStr: string, now: Date): number {
  const visit = Date.parse(`${dateStr}T00:00:00.000Z`);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((visit - today) / 86_400_000);
}

function StreakPill({ count, frozen }: { count: number; frozen: boolean }) {
  return <Pill label={frozen ? `♥ ${count} · frozen` : `♥ ${count}`} />;
}

function QuestionHero({ onAnswer }: { onAnswer: () => void }) {
  const colors = useColors();
  const router = useRouter();
  const { locale, toggle } = useLocale();
  const { question, streak, peerName, cryptoReady, loading } = useRitual();
  const text = locale === "ne" ? question.textNe : question.textEn;

  return (
    <View style={[styles.questionCard, shadows.card, { backgroundColor: colors.peach }]}>
      <View style={styles.questionTop}>
        <Text style={[styles.questionEyebrow, { color: colors.foreground }]}>TODAY&apos;S QUESTION</Text>
        {streak.connected ? <StreakPill count={streak.count} frozen={streak.frozen} /> : null}
      </View>
      {loading ? (
        <Text style={[styles.questionLoading, { color: colors.foreground }]}>Loading today&apos;s question…</Text>
      ) : !question.connected ? (
        <View>
          <Text style={[styles.questionText, { color: colors.foreground }]}>A daily question for two, revealed only when you both answer.</Text>
          <Text style={[styles.questionHint, { color: colors.foreground }]}>Daily questions unlock when you connect.</Text>
          <PrimaryButton label="Invite your person" icon="paperplane.fill" onPress={() => router.push("/invite")} />
        </View>
      ) : !cryptoReady ? (
        <View>
          <Text style={[styles.questionText, { color: colors.foreground }]}>{text}</Text>
          <Text style={[styles.questionHint, { color: colors.foreground }]}>Unlock to read and answer today&apos;s question.</Text>
          <PrimaryButton label="Unlock with recovery phrase" icon="lock.fill" onPress={() => router.push("/restore-keys")} />
        </View>
      ) : (
        <View>
          <Text style={[styles.questionText, { color: colors.foreground }]}>{text}</Text>
          <View style={styles.questionMeta}>
            <Text style={[styles.questionCategory, { color: colors.foreground }]}>{categoryLabels[question.category] ?? "Daily"}</Text>
            <Pressable onPress={toggle} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={[styles.localeToggle, { color: colors.primary }]}>{locale === "en" ? "नेपालीमा पढ्नुहोस्" : "Read in English"}</Text>
            </Pressable>
          </View>
          {!question.myAnswer ? (
            <View>
              <Text style={[styles.questionHint, { color: colors.foreground }]}>Answer first — {peerName}&apos;s answer stays hidden until you both answer.</Text>
              <PrimaryButton label="Answer today's question" icon="checkmark" onPress={onAnswer} />
            </View>
          ) : !question.revealed ? (
            <View style={[styles.answerBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.answerLabel, { color: colors.primary }]}>YOUR ANSWER · WAITING FOR {peerName.toUpperCase()}</Text>
              <Text style={[styles.answerText, { color: colors.foreground }]}>{question.myAnswer}</Text>
            </View>
          ) : (
            <View style={styles.revealedPair}>
              <View style={[styles.answerBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.answerLabel, { color: colors.primary }]}>YOU</Text>
                <Text style={[styles.answerText, { color: colors.foreground }]}>{question.myAnswer}</Text>
              </View>
              <View style={[styles.answerBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.answerLabel, { color: colors.primary }]}>{peerName.toUpperCase()}</Text>
                <Text style={[styles.answerText, { color: colors.foreground }]}>{question.partnerAnswer ?? ""}</Text>
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function CityLine({ city, timezone, now, weather }: { city: string | null; timezone: string | null; now: Date; weather: { tempC: number; label: string } | null }) {
  const colors = useColors();
  if (!city) return null;
  const time = timeInTimezone(timezone, now);
  const parts = [city, time, weather ? `${weather.tempC}° ${weather.label}` : null].filter(Boolean);
  return <Text style={[styles.cityLine, { color: colors.muted }]}>{parts.join(" · ")}</Text>;
}

function CountdownCard({ onEdit }: { onEdit: () => void }) {
  const colors = useColors();
  const now = useNow();
  const { visit } = useRitual();
  const weather = useCityWeather(visit.me.city, visit.peer?.city ?? null);
  if (!visit.connected) return null;

  if (!visit.date) {
    return (
      <Pressable accessibilityRole="button" onPress={onEdit} style={[styles.visitCta, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.visitCtaIcon, { color: colors.primary }]}>✦</Text>
        <Text style={[styles.visitCtaTitle, { color: colors.foreground }]}>Set your next visit</Text>
        <Text style={[styles.visitCtaBody, { color: colors.muted }]}>Pick a date and a place to count down to together</Text>
      </Pressable>
    );
  }

  const days = daysUntil(visit.date, now);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Edit next visit" onPress={onEdit} style={[styles.countdownCard, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.countdownTop}>
        <Text style={[styles.countdownEyebrow, { color: colors.primary }]}>NEXT VISIT</Text>
        <Text style={[styles.countdownEdit, { color: colors.primary }]}>Edit</Text>
      </View>
      {days < 0 ? (
        <Text style={[styles.countdownPassed, { color: colors.foreground }]}>This date has passed — plan the next one together.</Text>
      ) : (
        <View style={styles.countdownRow}>
          <Text style={[styles.countdownDays, { color: colors.primary }]}>{days}</Text>
          <View style={styles.countdownCopy}>
            <Text style={[styles.countdownLabel, { color: colors.foreground }]}>{days === 0 ? "Today is the day!" : days === 1 ? "day until you meet" : "days until you meet"}</Text>
            {visit.place ? <Text style={[styles.countdownPlace, { color: colors.muted }]}>⌖ {visit.place}</Text> : null}
          </View>
        </View>
      )}
      <View style={styles.cityBlock}>
        <CityLine city={visit.me.city} timezone={visit.me.timezone} now={now} weather={weather.a} />
        <CityLine city={visit.peer?.city ?? null} timezone={visit.peer?.timezone ?? null} now={now} weather={weather.b} />
        {!visit.me.city && !visit.peer?.city ? <Text style={[styles.cityHint, { color: colors.muted }]}>Add your cities in profile settings to see both times here.</Text> : null}
      </View>
    </Pressable>
  );
}

function AnswerSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useColors();
  const { locale } = useLocale();
  const { question, peerName, canAnswer, submitAnswer } = useRitual();
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  if (!visible) return null;
  const text = locale === "ne" ? question.textNe : question.textEn;

  const send = async () => {
    if (!answer.trim() || sending) return;
    setSending(true);
    try {
      if (await submitAnswer(answer.trim())) {
        setAnswer("");
        onClose();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <BottomSheet>
        <SheetHeader eyebrow="TODAY'S QUESTION" title={categoryLabels[question.category] ?? "Daily"} onClose={onClose} />
        <Surface style={styles.sheetQuestion}>
          <Text style={[styles.sheetQuestionText, { color: colors.foreground }]}>{text}</Text>
        </Surface>
        <FieldLabel>Your answer (blind until you both answer)</FieldLabel>
        <HamiTextArea value={answer} onChangeText={setAnswer} placeholder={`Write honestly — ${peerName} can't see this yet…`} style={styles.sheetArea} />
        <PrimaryButton label={sending ? "Sending…" : canAnswer ? "Send answer" : "Waiting for encryption setup"} icon="checkmark" onPress={send} />
      </BottomSheet>
    </Modal>
  );
}

function VisitSheet({ visible, initialDate, initialPlace, onClose }: { visible: boolean; initialDate: string; initialPlace: string; onClose: () => void }) {
  const { saveVisit } = useRitual();
  const [date, setDate] = useState(initialDate);
  const [place, setPlace] = useState(initialPlace);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (visible) {
      setDate(initialDate);
      setPlace(initialPlace);
    }
  }, [visible, initialDate, initialPlace]);
  if (!visible) return null;

  const save = async () => {
    if (!date.trim() || saving) return;
    setSaving(true);
    try {
      if (await saveVisit(date.trim(), place.trim())) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <BottomSheet>
        <SheetHeader eyebrow="COUNT DOWN TOGETHER" title="Next visit" onClose={onClose} />
        <FieldLabel>Meeting date</FieldLabel>
        <HamiInput value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
        <FieldLabel>Place (optional, encrypted)</FieldLabel>
        <HamiInput value={place} onChangeText={setPlace} placeholder="Where will you meet?" />
        <PrimaryButton label={saving ? "Saving…" : "Save next visit"} icon="checkmark" onPress={save} />
      </BottomSheet>
    </Modal>
  );
}

export function RitualSection() {
  const { visit } = useRitual();
  const [answerOpen, setAnswerOpen] = useState(false);
  const [visitOpen, setVisitOpen] = useState(false);
  return (
    <View>
      <QuestionHero onAnswer={() => setAnswerOpen(true)} />
      <View style={styles.sectionGap}>
        <CountdownCard onEdit={() => setVisitOpen(true)} />
      </View>
      <AnswerSheet visible={answerOpen} onClose={() => setAnswerOpen(false)} />
      <VisitSheet visible={visitOpen} initialDate={visit.date ?? ""} initialPlace={visit.place && !visit.locked ? visit.place : ""} onClose={() => setVisitOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionGap: { marginTop: spacing.lg, marginBottom: 2 },
  questionCard: { borderRadius: 26, padding: spacing.xl, marginBottom: 2 },
  questionTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.md },
  questionEyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6 },
  questionLoading: { fontSize: 14, lineHeight: 20, paddingVertical: spacing.md },
  questionText: { fontSize: 19, lineHeight: 26, fontWeight: "700", letterSpacing: -0.2 },
  questionHint: { fontSize: 13, lineHeight: 19, marginTop: spacing.md, marginBottom: spacing.lg },
  questionMeta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.md, marginBottom: spacing.sm },
  questionCategory: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  localeToggle: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  answerBox: { borderWidth: 1, borderRadius: radius.lg, padding: 14, marginTop: spacing.sm },
  answerLabel: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.2, marginBottom: 6 },
  answerText: { fontSize: 14, lineHeight: 20 },
  revealedPair: { gap: spacing.sm, marginTop: spacing.xs },
  visitCta: { borderWidth: 1, borderStyle: "dashed", borderRadius: radius.xl, padding: spacing.lg, marginBottom: 2 },
  visitCtaIcon: { fontSize: 22, fontWeight: "800" },
  visitCtaTitle: { fontSize: 16, lineHeight: 21, fontWeight: "800", marginTop: 6 },
  visitCtaBody: { fontSize: 12, lineHeight: 16, marginTop: 4 },
  countdownCard: { borderWidth: 1, borderRadius: radius.xl, padding: spacing.xl, marginBottom: 2 },
  countdownTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.sm },
  countdownEyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6 },
  countdownEdit: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  countdownPassed: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  countdownRow: { flexDirection: "row", alignItems: "center" },
  countdownDays: { fontSize: 56, lineHeight: 60, fontWeight: "800", letterSpacing: -1.5, minWidth: 84 },
  countdownCopy: { flex: 1, marginLeft: spacing.md },
  countdownLabel: { fontSize: 16, lineHeight: 22, fontWeight: "800" },
  countdownPlace: { fontSize: 13, lineHeight: 18, marginTop: 4 },
  cityBlock: { marginTop: spacing.lg, gap: 4 },
  cityLine: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  cityHint: { fontSize: 12, lineHeight: 16 },
  sheetQuestion: { padding: spacing.lg, marginBottom: spacing.lg },
  sheetQuestionText: { fontSize: 16, lineHeight: 23, fontWeight: "700" },
  sheetArea: { minHeight: 120 },
});
