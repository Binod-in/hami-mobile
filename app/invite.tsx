import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { BackHeader, HamiInput, PrimaryButton, TextButton } from "@/components/hami-primitives";
import { useHami } from "@/lib/hami-context";
import { useColors } from "@/hooks/use-colors";
import { plum, radius, spacing } from "@/lib/design-tokens";

export default function InviteScreen() {
  const colors = useColors();
  const router = useRouter();
  const { inviteCode, connectionStatus, createInvite, acceptInvite } = useHami();
  const [enteredCode, setEnteredCode] = useState("");
  const [notice, setNotice] = useState("");
  const [code, setCode] = useState(inviteCode ?? "");

  const generate = () => { const next = createInvite(); setCode(next); setNotice("Your invite is ready to share."); };
  const share = async () => { if (!code) return; await Share.share({ message: `Join my private HAMI space: hami://connect?code=${code}` }); };
  const accept = () => { if (acceptInvite(enteredCode)) { setNotice("Invite accepted. Add their profile details to finish connecting."); router.replace("/partner-setup"); } else setNotice("That invite code is not valid on this account."); };

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <BackHeader eyebrow="PRIVATE INVITE" title="Bring your person in." subtitle="Create a private link so someone can make their own account and join your shared home." onBack={() => router.back()} />
          <View style={styles.card}>
            <Text style={styles.cardEyebrow}>YOUR INVITE CODE</Text>
            <Text style={styles.code}>{code || "------"}</Text>
            <Text style={styles.cardBody}>{connectionStatus === "pending" ? "Waiting for your person to accept." : "Generate a one-time code and share it privately."}</Text>
            {code ? <PrimaryButton label="Share invite link" icon="paperplane.fill" onPress={share} /> : <PrimaryButton label="Create invite link" icon="link" onPress={generate} />}
          </View>
          <View style={styles.divider}>
            <View style={[styles.line, { backgroundColor: colors.border }]} />
            <Text style={[styles.or, { color: colors.muted }]}>OR ENTER AN INVITE</Text>
            <View style={[styles.line, { backgroundColor: colors.border }]} />
          </View>
          <HamiInput value={enteredCode} onChangeText={setEnteredCode} autoCapitalize="characters" placeholder="HAMI-ABC123" style={styles.codeInput} />
          <PrimaryButton label="Accept invite" icon="checkmark" onPress={accept} />
          {notice ? <Text style={[styles.notice, { color: colors.primary }]}>{notice}</Text> : null}
          <Text style={[styles.helper, { color: colors.muted }]}>In the production version, the link will open account creation and connect both verified accounts after acceptance.</Text>
          <TextButton label="Add partner details manually" onPress={() => router.replace("/partner-setup")} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingBottom: spacing.xxxl },
  card: { backgroundColor: plum.bg, borderRadius: radius.xl, padding: spacing.xl, marginTop: 30 },
  cardEyebrow: { color: plum.kicker, fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6 },
  code: { color: plum.text, fontSize: 31, lineHeight: 37, fontWeight: "900", letterSpacing: 3, marginVertical: spacing.lg },
  cardBody: { color: plum.body, fontSize: 13, lineHeight: 19, marginBottom: spacing.lg },
  divider: { flexDirection: "row", alignItems: "center", gap: 9, marginVertical: spacing.xl },
  line: { height: 1, flex: 1 },
  or: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1 },
  codeInput: { letterSpacing: 1 },
  notice: { fontSize: 13, lineHeight: 18, marginTop: 14 },
  helper: { fontSize: 12, lineHeight: 17, marginTop: spacing.xl },
});
