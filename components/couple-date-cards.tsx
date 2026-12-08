import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";

import { PrimaryButton } from "@/components/hami-primitives";
import { useColors } from "@/hooks/use-colors";
import { useCoupleDates } from "@/hooks/use-couple-dates";
import { plum, radius, shadows, spacing } from "@/lib/design-tokens";

/** Gentle looping bounce for the birthday moment. Transform-only, native-driven. */
function Celebration({ glyph }: { glyph: string }) {
  const bounce = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bounce, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(bounce, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [bounce]);
  const scale = bounce.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] });
  const rotate = bounce.interpolate({ inputRange: [0, 1], outputRange: ["-8deg", "8deg"] });
  return (
    <Animated.View style={[styles.celebration, { transform: [{ scale }, { rotate }] }]}>
      <Text style={styles.celebrationGlyph}>{glyph}</Text>
    </Animated.View>
  );
}

function WishButton({ sent, sending, label, onPress }: { sent: boolean; sending: boolean; label: string; onPress: () => void }) {
  if (sent) return null;
  return (
    <View style={styles.wishGap}>
      <PrimaryButton label={sending ? "Sending…" : label} icon="gift.fill" onPress={onPress} />
    </View>
  );
}

export function UpcomingDatesCard() {
  const colors = useColors();
  const { connected, peerName, partnerBirthday, anniversary } = useCoupleDates();
  const rows = [
    partnerBirthday && !partnerBirthday.isToday ? { icon: "🎂", title: `${peerName}'s birthday`, text: partnerBirthday.text } : null,
    anniversary && !anniversary.isToday ? { icon: "♥", title: "Anniversary", text: anniversary.text } : null,
  ].filter((row): row is { icon: string; title: string; text: string } => row !== null);
  if (!connected || rows.length === 0) return null;
  return (
    <View style={[styles.upcoming, shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.upcomingEyebrow, { color: colors.primary }]}>COMING UP</Text>
      {rows.map((row) => (
        <View key={row.title} style={styles.upcomingRow}>
          <Text style={styles.upcomingIcon}>{row.icon}</Text>
          <Text style={[styles.upcomingTitle, { color: colors.foreground }]}>{row.title}</Text>
          <Text style={[styles.upcomingText, { color: colors.primary }]}>{row.text}</Text>
        </View>
      ))}
    </View>
  );
}

export function SurpriseCards() {
  const { connected, peerName, partnerBirthday, anniversary, ownBirthdayToday, wishedBirthday, wishedAnniversary, sendWish } = useCoupleDates();
  const [sending, setSending] = useState<"birthday" | "anniversary" | null>(null);
  if (!connected) return null;

  const wishBirthday = async () => {
    setSending("birthday");
    try {
      await sendWish("birthday", `Happy birthday, ${peerName}! 🎂`);
    } finally {
      setSending(null);
    }
  };
  const wishAnniversary = async () => {
    setSending("anniversary");
    try {
      const years = anniversary?.years ?? 0;
      await sendWish("anniversary", years > 0 ? `Happy anniversary — ${years} ${years === 1 ? "year" : "years"} together ♥` : "Happy anniversary ♥");
    } finally {
      setSending(null);
    }
  };

  return (
    <View style={styles.surprises}>
      {partnerBirthday?.isToday ? (
        <View style={[styles.surprise, shadows.card, { backgroundColor: plum.bg }]}>
          <Celebration glyph="🎂" />
          <Text style={styles.surpriseKicker}>TODAY IS {peerName.toUpperCase()}&apos;S BIRTHDAY</Text>
          <Text style={styles.surpriseTitle}>Make their day.</Text>
          {wishedBirthday ? <Text style={styles.surpriseSent}>Wish sent ♥</Text> : null}
          <WishButton sent={wishedBirthday} sending={sending === "birthday"} label="Send a birthday wish" onPress={wishBirthday} />
        </View>
      ) : null}
      {ownBirthdayToday ? (
        <View style={[styles.surprise, shadows.card, { backgroundColor: plum.bg }]}>
          <Celebration glyph="🎉" />
          <Text style={styles.surpriseKicker}>TODAY IS YOUR DAY</Text>
          <Text style={styles.surpriseTitle}>Happy Birthday!</Text>
          <Text style={[styles.surpriseBody, { color: plum.body }]}>We hope {peerName} spoils you today.</Text>
        </View>
      ) : null}
      {anniversary?.isToday ? (
        <View style={[styles.surprise, shadows.card, { backgroundColor: plum.bg }]}>
          <Celebration glyph="♥" />
          <Text style={styles.surpriseKicker}>HAPPY ANNIVERSARY</Text>
          <Text style={styles.surpriseTitle}>{(anniversary.years ?? 0) > 0 ? `${anniversary.years} ${(anniversary.years ?? 0) === 1 ? "year" : "years"} together` : "Your story starts today"}</Text>
          {wishedAnniversary ? <Text style={styles.surpriseSent}>Wish sent ♥</Text> : null}
          <WishButton sent={wishedAnniversary} sending={sending === "anniversary"} label="Send an anniversary wish" onPress={wishAnniversary} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  upcoming: { borderWidth: 1, borderRadius: radius.xl, padding: spacing.lg, marginBottom: 2 },
  upcomingEyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: spacing.sm },
  upcomingRow: { flexDirection: "row", alignItems: "center", paddingVertical: 7 },
  upcomingIcon: { fontSize: 20, width: 30 },
  upcomingTitle: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: "800" },
  upcomingText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  surprises: { gap: spacing.md, marginBottom: 2 },
  surprise: { borderRadius: 26, padding: spacing.xl, alignItems: "center" },
  celebration: { width: 72, height: 72, borderRadius: 36, backgroundColor: plum.soft, alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  celebrationGlyph: { fontSize: 34 },
  surpriseKicker: { color: plum.kicker, fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, textAlign: "center" },
  surpriseTitle: { color: plum.text, fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4, textAlign: "center", marginTop: spacing.sm },
  surpriseBody: { fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: spacing.sm },
  surpriseSent: { color: plum.kicker, fontSize: 13, lineHeight: 18, fontWeight: "800", marginTop: spacing.md },
  wishGap: { width: "100%", marginTop: spacing.lg },
});
