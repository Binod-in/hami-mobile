import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { BackHeader, HamiInput, PrimaryButton, TextButton } from "@/components/hami-primitives";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { plum, radius, spacing } from "@/lib/design-tokens";

function errorText(error: unknown, fallback: string): string {
  const message = (error as { message?: string })?.message;
  return typeof message === "string" && message.length > 0 ? message : fallback;
}

export default function InviteScreen() {
  const colors = useColors();
  const router = useRouter();
  const { code: prefillCode } = useLocalSearchParams<{ code?: string }>();
  const [enteredCode, setEnteredCode] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const invitesQuery = trpc.connections.myInvites.useQuery(undefined, { refetchOnWindowFocus: false });
  const utils = trpc.useUtils();
  const createMutation = trpc.connections.createInvite.useMutation();
  const acceptMutation = trpc.connections.acceptInvite.useMutation();

  const connection = connectionsQuery.data?.[0] ?? null;
  const pendingInvite = (invitesQuery.data ?? []).find((invite) => invite.status === "pending") ?? null;

  useEffect(() => {
    if (typeof prefillCode === "string" && prefillCode.trim()) {
      setEnteredCode(prefillCode.trim().toUpperCase());
      setNotice("Invite code ready — tap Accept invite to connect.");
    }
  }, [prefillCode]);

  const refresh = () => {
    void connectionsQuery.refetch();
    void invitesQuery.refetch();
  };

  const generate = async () => {
    setBusy(true);
    try {
      await createMutation.mutateAsync();
      setNotice("Your invite is ready to share. It expires in 7 days.");
      refresh();
    } catch (error) {
      setNotice(errorText(error, "Could not create an invite. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!pendingInvite) return;
    await Share.share({ message: `Join my private HAMI space: hami://connect?code=${pendingInvite.code}` });
  };

  const accept = async () => {
    if (!enteredCode.trim()) {
      setNotice("Enter the invite code your person shared with you.");
      return;
    }
    setBusy(true);
    try {
      await acceptMutation.mutateAsync({ code: enteredCode.trim() });
      setNotice("Invite accepted. Add their profile details to finish connecting.");
      void utils.connections.list.invalidate();
      router.replace("/partner-setup");
    } catch (error) {
      setNotice(errorText(error, "That invite code is not valid."));
    } finally {
      setBusy(false);
    }
  };

  const loading = connectionsQuery.isLoading || invitesQuery.isLoading;

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <BackHeader eyebrow="PRIVATE INVITE" title="Bring your person in." subtitle="Create a private link so someone can make their own account and join your shared home." onBack={() => router.back()} />
          <View style={styles.card}>
            <Text style={styles.cardEyebrow}>YOUR INVITE CODE</Text>
            {loading ? (
              <ActivityIndicator color={plum.text} style={styles.loader} />
            ) : (
              <Text style={styles.code}>{connection ? "♥" : (pendingInvite?.code ?? "------")}</Text>
            )}
            <Text style={styles.cardBody}>
              {connection
                ? `You're connected${connection.peer?.displayName ? ` with ${connection.peer.displayName}` : ""}.`
                : pendingInvite
                  ? "Waiting for your person to accept. Only one code stays active at a time."
                  : "Generate a one-time code and share it privately."}
            </Text>
            {!connection && (pendingInvite
              ? <PrimaryButton label="Share invite link" icon="paperplane.fill" onPress={share} />
              : <PrimaryButton label={busy ? "Creating…" : "Create invite link"} icon="link" onPress={generate} />)}
            {connection ? <PrimaryButton label="Partner details" icon="heart.fill" onPress={() => router.push("/partner-setup")} /> : null}
          </View>
          {!connection ? (
            <View>
              <View style={styles.divider}>
                <View style={[styles.line, { backgroundColor: colors.border }]} />
                <Text style={[styles.or, { color: colors.muted }]}>OR ENTER AN INVITE</Text>
                <View style={[styles.line, { backgroundColor: colors.border }]} />
              </View>
              <HamiInput value={enteredCode} onChangeText={setEnteredCode} autoCapitalize="characters" placeholder="HAMI-ABC123" style={styles.codeInput} />
              <PrimaryButton label={busy ? "Accepting…" : "Accept invite"} icon="checkmark" onPress={accept} />
            </View>
          ) : null}
          {notice ? <Text style={[styles.notice, { color: colors.primary }]}>{notice}</Text> : null}
          <Text style={[styles.helper, { color: colors.muted }]}>Invites expire after 7 days. Only someone with your code can connect, and you can only have one partner connection.</Text>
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
  loader: { marginVertical: spacing.xl },
  cardBody: { color: plum.body, fontSize: 13, lineHeight: 19, marginBottom: spacing.lg },
  divider: { flexDirection: "row", alignItems: "center", gap: 9, marginVertical: spacing.xl },
  line: { height: 1, flex: 1 },
  or: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1 },
  codeInput: { letterSpacing: 1 },
  notice: { fontSize: 13, lineHeight: 18, marginTop: 14 },
  helper: { fontSize: 12, lineHeight: 17, marginTop: spacing.xl },
});
